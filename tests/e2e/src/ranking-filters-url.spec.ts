import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { AP } from './demo.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { choose } from './choose.ts';

// AIV-P1-496: the ranking keeps its filters and sort in the address, its columns sort with aria-sort, and an empty
// result says so once. As AP, admin of "Demo" (seed.ts); synthetic cast only.

async function openRanking(page: Page) {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  await expect(table.getByRole('checkbox', { name: /^Select / })).toHaveCount(9); // eight rows and Select all
  await hydrated(page.getByRole('searchbox', { name: 'Search candidates' }));
  return table;
}
const missing = (page: Page) => page.getByRole('combobox', { name: 'Missing evidence' });

test('Scenario: Refresh keeps filters and sort', async ({ page }) => {
  const table = await openRanking(page);
  await choose(missing(page), { index: 1 });
  const chosen = (await missing(page).innerText()).trim();
  await table.getByRole('button', { name: 'Candidate', exact: true }).click();
  await expect(table.getByRole('columnheader', { name: 'Candidate', exact: true })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  const params = new URL(page.url()).searchParams;
  expect(params.get('missing')).toBe(chosen);
  expect(params.get('sort')).toBe('candidate');
  await page.reload();
  await expect(missing(page)).toHaveText(chosen);
  await expect(table.getByRole('columnheader', { name: 'Candidate', exact: true })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
});

test('Scenario: Back from a profile keeps the filter and the search, and the search is not in the address', async ({
  page,
}) => {
  const table = await openRanking(page);
  await choose(missing(page), { index: 1 });
  const chosen = (await missing(page).innerText()).trim();
  await page.getByRole('searchbox', { name: 'Search candidates' }).fill('a');
  // AGENTS.md 1.2: a name searched for is never in the address or in browser storage.
  expect(page.url()).not.toContain('search');
  expect(new URL(page.url()).searchParams.has('q')).toBe(false);
  // The scroll position comes back with the filters (E13): scroll down, leave, return.
  await page.evaluate(() => window.scrollTo(0, 400));
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(0);
  await table.getByRole('link').first().click();
  await expect(page).toHaveURL(/\/app\/candidates\//);
  await page.goBack();
  await expect(table).toBeVisible();
  await expect(missing(page)).toHaveText(chosen);
  await expect(page.getByRole('searchbox', { name: 'Search candidates' })).toHaveValue('a');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test('Scenario: Columns are sortable with aria-sort, by keyboard', async ({ page }) => {
  const table = await openRanking(page);
  // "Up to" is one tick away in Columns since the ranking redesign: the Score cell states it in words.
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Up to' }).check();
  await page.keyboard.press('Escape');
  // The closing popover hands focus back to its trigger a tick later; focusing the header before that loses the race.
  await expect(page.getByRole('button', { name: 'Columns', exact: true })).toBeFocused();
  const upTo = table.getByRole('button', { name: 'Up to' });
  await expect(table.getByRole('columnheader', { name: 'Score' })).toHaveAttribute('aria-sort', 'descending');
  await upTo.focus();
  await page.keyboard.press('Enter');
  await expect(table.getByRole('columnheader', { name: 'Up to' })).toHaveAttribute('aria-sort', 'descending');
  await expect(table.getByRole('columnheader', { name: 'Score' })).not.toHaveAttribute('aria-sort', /.+/);
  expect(new URL(page.url()).searchParams.get('sort')).toBe('-upTo');
  await expect(upTo).toBeFocused();
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
});

test('Scenario: One empty message, with Clear filters', async ({ page }) => {
  const table = await openRanking(page);
  await page.getByRole('searchbox', { name: 'Search candidates' }).fill('zzz');
  await expect(page.getByText('No candidates match these filters.')).toHaveCount(1);
  await expectAccessible(page);
  await table.getByRole('button', { name: 'Clear filters' }).click();
  await expect(table.getByRole('checkbox', { name: /^Select / })).toHaveCount(9);
  await expect(page.getByText('Showing 8 of 8')).toBeVisible();
});
