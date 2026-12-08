import { expect, test } from '@playwright/test';
import { readSession, resealSession, signIn } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-398: sessions end when they should. The server's clock cannot be moved from the browser, so the idle cases
// re-seal the session token with older times, using the e2e-only secret. Leila Agency (seed.ts, admin of "Oasis
// Talent", used by no other spec) signs in here, because "Sign out everywhere" ends every session she has. Serial:
// the last test revokes her sessions. Oasis Talent keeps the default idle limit, 12 hours.

test.describe.configure({ mode: 'serial' });

const LEILA = 'leila@example.com';
const SESSION = '__Host-credalent-session';
const HOUR = 60 * 60;
const now = () => Math.floor(Date.now() / 1000);

test('Scenario: Idle timeout is enforced', async ({ page, context, baseURL }) => {
  await signIn(page, { email: LEILA });
  await expect(page).toHaveURL(/\/app$/);
  // With "Keep me signed in", her last request 13 hours ago, past the 12-hour limit. The sign-in time stays real: a
  // reused database keeps an earlier run's "Sign out everywhere", which refuses any session signed in before it.
  await resealSession(context, baseURL ?? '', {
    remember: true,
    lastSeen: now() - 13 * HOUR,
    checkedAt: now() - 13 * HOUR,
  });
  await page.goto('/app/jobs');
  await expect(page).toHaveURL('/sign-in?next=%2Fapp%2Fjobs');
});

test('Scenario: Activity keeps the session alive', async ({ page, context, baseURL }) => {
  await signIn(page, { email: LEILA });
  await expect(page).toHaveURL(/\/app$/);
  // Her last request was 20 minutes ago; the workspace's limit is read again (more than an hour since the last read).
  await resealSession(context, baseURL ?? '', {
    remember: true,
    lastSeen: now() - 20 * 60,
    checkedAt: now() - 2 * HOUR,
  });
  await page.goto('/app/jobs');
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
  expect((await readSession(context))['lastSeen']).toBeGreaterThan(now() - 60);
});

for (const theme of themes)
  test(`axe passes on Your sessions (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: LEILA });
    await page.goto('/app/settings#members');
    await expect(page.getByRole('heading', { name: 'Your sessions' })).toBeVisible();
    await expectAccessible(page);
  });

test('Scenario: Sign out everywhere kills a copied cookie', async ({ page, context, browser }) => {
  await signIn(page, { email: LEILA });
  await expect(page).toHaveURL(/\/app$/);
  // The same cookie in a second browser.
  const copied = (await context.cookies()).filter((c) => c.name === SESSION);
  const second = await browser.newContext();
  await second.addCookies(copied);
  const other = await second.newPage();
  await other.goto('/app/jobs');
  await expect(other.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();

  await page.goto('/app/settings#members');
  const button = page.getByRole('button', { name: 'Sign out everywhere' });
  // The keyboard path: the button takes focus and Enter signs out.
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in/);

  await other.goto('/app/jobs');
  await expect(other).toHaveURL('/sign-in?next=%2Fapp%2Fjobs');
  await second.close();
});
