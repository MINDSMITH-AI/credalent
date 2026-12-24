import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';

// AIV-P1-398: "Sign out everywhere" ends every session. The idle and length limits are unit-tested (server/auth.test.ts).
// Leila Agency (seed.ts, admin of "Oasis Talent", used by no other spec) signs in here, because it ends every session
// she has.
const LEILA = 'leila@example.com';
const SESSION = '__Host-credalent-session';

test('Scenario: Sign out everywhere kills a copied cookie', async ({ page, context, browser }) => {
  await signIn(page, { email: LEILA, fresh: true });
  await expect(page).toHaveURL(/\/app$/);
  // The same cookie in a second browser.
  const copied = (await context.cookies()).filter((c) => c.name === SESSION);
  const second = await browser.newContext();
  await second.addCookies(copied);
  const other = await second.newPage();
  await other.goto('/app/jobs');
  await expect(other.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();

  await page.goto('/app/account');
  const button = page.getByRole('button', { name: 'Sign out everywhere' });
  const logout = page.waitForRequest((request) => request.url().startsWith('http://localhost:3299/logout'));
  await button.click();
  // AIV-P1-399: the tenant's session ends too, naming the account by its opaque hint.
  expect(new URL((await logout).url()).searchParams.get('logout_hint')).toBe('synthetic-logout-hint');
  await expect(page).toHaveURL(/\/sign-in$/);

  await other.goto('/app/jobs');
  await expect(other).toHaveURL('/sign-in?next=%2Fapp%2Fjobs');
  await second.close();
});
