import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated } from './gallery.ts';

// AIV-P1-325: a match only from cited evidence. In AP's workspace "Demo" (seed.ts) on Senior AI Engineer, Tarek
// Mansour, Priya Nair and Omar Al Suwaidi have no evidence; Arjun Menon's one checked repository proves one competency.
const AP = 'ap@example.com';

async function openRanking(page: Page) {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  const job = page.getByRole('link', { name: 'Senior AI Engineer' });
  await hydrated(job); // a click before React has hydrated the link is lost
  await job.click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent', { timeout: 30_000 });
  return page.getByRole('table', { name: 'Ranked candidates' });
}

test('Scenario: No evidence means no match: "Not yet scored", after every scored person', async ({ page }) => {
  const table = await openRanking(page);
  // Every assessed person is in the table, those with no evidence too (AIV-P1-322).
  const rows = table.getByRole('row').filter({ has: page.getByRole('cell') });
  const tarek = rows.filter({ hasText: 'Tarek Mansour' });
  await expect(tarek).toContainText('Not yet scored');
  await expect(tarek).toContainText('No evidence to score yet');
  await expect(tarek).not.toContainText(' of 100');
  // Still listed, after everyone with a match.
  const names = await rows.evaluateAll((all) => all.map((row) => row.textContent ?? ''));
  const lastScored = names.findLastIndex((text) => /\d+ of 100/.test(text));
  expect(names.findIndex((text) => text.includes('Tarek Mansour'))).toBeGreaterThan(lastScored);
  await expectAccessible(page);
});

test('Scenario: Meets need agrees with the bars: Arjun meets the need on 1 of 6', async ({ page }) => {
  const table = await openRanking(page);
  // On the Ranking: his row's evidence coverage counts 1 of 6; its details, opened from the row's arrow, tag each
  // competency with its points out of 100 (AIV-P1-692).
  await expect(async () => {
    const arrow = table.getByRole('button', { name: 'Details for Arjun Menon' });
    if ((await arrow.getAttribute('aria-expanded')) !== 'true') await arrow.click({ timeout: 1000 });
    await expect(arrow).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
  }).toPass();
  const row = table.getByRole('row').filter({ has: page.getByRole('link', { name: 'Arjun Menon', exact: true }) });
  await expect(row).toContainText('1 of 6');
  await expect(table.getByRole('list', { name: 'Competencies' })).toContainText(
    /Python service engineering \d+ of \d+ backed/,
  );
  await table.getByRole('link', { name: 'Arjun Menon', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Arjun Menon' })).toBeVisible({ timeout: 30_000 });
  await expect(
    page.locator('section:has(> #fit)').getByText('Inspected work meets the need on 1 of 6', { exact: true }),
  ).toBeVisible();
});

test("Scenario: Tarek's profile says Not yet scored, with no CV status and every competency short of evidence", async ({
  page,
}) => {
  const table = await openRanking(page);
  await table.getByRole('link', { name: 'Tarek Mansour', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tarek Mansour' })).toBeVisible({ timeout: 30_000 });
  const fit = page.locator('section:has(> #fit)');
  await expect(fit).toContainText('Not yet scored');
  // His assessment is done: no "Reading the CV" or "Assessing" status.
  await expect(fit).not.toContainText(/Reading|Assessing|Not started/);
  await expect(page.getByText('No evidence is cited for this competency yet.').first()).toBeVisible();
  // The summary gives the Ranking's suggestion, and Request evidence leads: nothing is backed (AIV-P1-278).
  const summary = page.getByRole('region', { name: 'At a glance' });
  await expect(summary).toContainText('Needs evidence');
  await expect(summary).toContainText('No evidence to score yet');
  await expect(summary.getByRole('button').first()).toHaveText(/^Request evidence/);
});
