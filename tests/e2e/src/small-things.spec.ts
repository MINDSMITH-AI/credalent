import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { AP } from './demo.ts';
import { expectAccessible, tickBox } from './gallery.ts';

// AIV-P1-497: the shared preview wording on the ranking's bulk previews, the theme toggle's icon and the favicon, as AP,
// admin of "Demo" (seed.ts). The empty-file reason is uploadFile.test.ts; Send again with a corrected address is
// evidence-request-not-delivered.spec.ts; Message's preview is message-candidates.spec.ts.

const bar = (page: Page) => page.getByRole('region', { name: 'Bulk actions' });
const tick = (table: ReturnType<Page['getByRole']>, name: string) =>
  tickBox(table.getByRole('checkbox', { name: `Select ${name}` }));

test('Scenario Outline: Every bulk preview on the ranking says "Nothing changes until you confirm."', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  await expect(table.getByRole('checkbox', { name: /^Select / })).toHaveCount(9); // eight rows and Select all
  for (const name of ['Sara Al Qahtani', 'Daniel Novak']) await tick(table, name);
  for (const action of ['Choose for interview', 'Add to decision pack', 'Request evidence']) {
    await bar(page).getByRole('button', { name: action }).click();
    const card = page.getByRole('dialog', { name: /^Preview: / });
    // An evidence request keeps a draft on Cancel, so it says what waits for the confirm: the send (AIV-P1-E23).
    await expect(card).toContainText(
      action === 'Request evidence' ? /Nothing is sent until you confirm\./ : /Nothing changes until you confirm[.,]/,
    );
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
