import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P2-038 (ADR-012): an operator changes a workspace's daily AI budget. The budget is changed on Nadia Freelance,
// whose figures no other spec reads. A
// reused local database holds earlier runs' copies, so rows are found by searching and taking the newest synthetic one.
// The figures, bounds and refusals are AiTokenUse.test.tsx, aiBudget.test.ts, setAiBudget.test.ts and
// tests/integration/src/ai-token-budget.test.ts. Synthetic people only.

const PIA = 'pia.platform@example.com';
const reason = 'Pilot cap agreed with the team';

const table = (page: Page) => page.getByRole('table', { name: 'Workspaces' });
const rowOf = (page: Page, name: string) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name, exact: true }), hasText: 'Synthetic' })
    .first();
/** The definition next to a term in the detail page's lists. */
const fact = (page: Page, term: string) =>
  page
    .getByRole('term')
    .filter({ hasText: new RegExp(`^${term}$`) })
    .locator('xpath=following-sibling::dd[1]');

async function openWorkspace(page: Page, name: string) {
  await signIn(page, { email: PIA });
  expect((await page.goto('/ops/workspaces'))?.status()).toBe(200);
  await page.getByRole('searchbox', { name: 'Search by workspace name' }).fill(name);
  await page.getByRole('searchbox', { name: 'Search by workspace name' }).press('Enter');
  await expect(table(page)).not.toHaveAttribute('aria-busy', 'true');
  return rowOf(page, name);
}

test('Scenario: Setting an override and a reset', async ({ page }) => {
  await (await openWorkspace(page, 'Nadia Freelance')).getByRole('link').click();

  // Setting an override: the shared preview, applied only by Confirm.
  await page.getByRole('textbox', { name: 'New daily budget (tokens)' }).fill('500,000');
  await page.getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
  await page.getByRole('button', { name: 'Preview change' }).click();
  const preview = page.getByRole('dialog', { name: 'Preview: change the daily AI budget' });
  await expect(preview).toContainText(/to 500,000 tokens per UTC day\./);
  await expectAccessible(page);
  await preview.getByRole('button', { name: 'Confirm change' }).click();
  await expect(preview).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Daily AI budget set to 500,000.' })).toBeVisible();
  await expect(fact(page, 'Daily AI budget')).toHaveText('500,000 (set by an operator)');
  await expect(fact(page, 'AI tokens today')).toHaveText(/ of 500,000Observed$/);
  // Both audit entries are written in the change's transaction: tests/integration/src/ai-token-budget.test.ts.

  // Reset to the platform default, with a reason.
  await page.getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
  await page.getByRole('button', { name: 'Reset to default' }).click();
  await preview.getByRole('button', { name: 'Confirm change' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Daily AI budget reset to the platform default.' }),
  ).toBeVisible();
  await expect(fact(page, 'Daily AI budget')).toHaveText('2,000,000 (platform default)');
});
