import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { AP } from './demo.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-497: the shared preview wording on the ranking's bulk previews, the theme toggle's icon and the favicon, as AP,
// admin of "Demo" (seed.ts). The empty-file reason is uploadFile.test.ts; Send again with a corrected address is
// evidence-request-not-delivered.spec.ts; Message's preview is message-candidates.spec.ts.

const bar = (page: Page) => page.getByRole('region', { name: 'Bulk actions' });
const tick = (table: ReturnType<Page['getByRole']>, name: string) =>
  expect(() => table.getByRole('checkbox', { name: `Select ${name}` }).check({ timeout: 1000 })).toPass();

test('Scenario Outline: Every bulk preview on the ranking says "Nothing changes until you confirm."', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  await expect(table.getByRole('checkbox', { name: /^Select / })).toHaveCount(7); // six a page and Select all
  for (const name of ['Sara Al Qahtani', 'Daniel Novak']) await tick(table, name);
  for (const action of ['Invite to interview', 'Add to decision pack', 'Request evidence']) {
    await bar(page).getByRole('button', { name: action }).click();
    const card = page.getByRole('region', { name: /^Preview: / });
    // One request-able person reads "...confirm, and nothing is sent.", several "...confirm. Nothing is sent...".
    await expect(card).toContainText(/Nothing changes until you confirm[.,]/);
    await card.getByRole('button', { name: 'Cancel' }).click();
    await expect(card).toHaveCount(0);
  }
});

test('Scenario: The theme toggle shows the theme it switches to, and /favicon.ico loads without a console error', async ({
  page,
}) => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on(
    'response',
    (response) => response.status() >= 400 && problems.push(`${response.status()} ${response.url()}`),
  );
  await signIn(page, { email: AP });
  await page.goto('/app');
  const toggle = (name: string) => page.getByRole('button', { name });
  await expect(toggle('Switch to dark theme')).toBeVisible();
  await expect(toggle('Switch to dark theme').locator('svg path')).toHaveCount(1); // the moon
  await expectAccessible(page);
  await toggle('Switch to dark theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(toggle('Switch to light theme').locator('svg circle')).toHaveCount(1); // the sun
  await expectAccessible(page);
  expect((await page.request.get('/favicon.ico')).status()).toBe(200);
  expect(problems).toEqual([]);
});
