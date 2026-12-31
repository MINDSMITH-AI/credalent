import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { AP } from './demo.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { choose } from './choose.ts';

// AIV-P1-496: Back from a profile keeps the ranking as it was, and a searched name never reaches the address. Sorting,
// the address and the empty result are Ranking.test.tsx. As AP, admin of "Demo" (seed.ts); synthetic cast only.

async function openRanking(page: Page) {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  await expect(table.getByRole('checkbox', { name: /^Select / })).toHaveCount(7); // five assessed, Priya who has a Round 1, and Select all
  await hydrated(page.getByRole('searchbox', { name: 'Search candidates' }));
  return table;
}
const missing = (page: Page) => page.getByRole('combobox', { name: 'Missing evidence' });

test('Scenario: Back from a profile keeps the filter and the search, and the search is not in the address', async ({
  page,
}) => {
  const table = await openRanking(page);
  await expectAccessible(page);
  await choose(missing(page), { index: 1 });
  const chosen = (await missing(page).innerText()).trim();
  await page.getByRole('searchbox', { name: 'Search candidates' }).fill('a');
  // AGENTS.md 1.2: a name searched for is never in the address or in browser storage.
  expect(page.url()).not.toContain('search');
  expect(new URL(page.url()).searchParams.has('q')).toBe(false);
  // The scroll position comes back with the filters (E13): scroll down, leave, return.
  // From 1024 px the page scrolls in its own area, not the window (AIV-P1-761).
  const area = page.locator('[data-page-scroll]');
  await area.evaluate((el) => el.scrollTo(0, 400));
  const scrolled = await area.evaluate((el) => el.scrollTop);
  expect(scrolled).toBeGreaterThan(0);
  await table.getByRole('link').first().click();
  await expect(page).toHaveURL(/\/app\/candidates\//);
  await page.goBack();
  await expect(table).toBeVisible();
  await expect(missing(page)).toHaveText(chosen);
  await expect(page.getByRole('searchbox', { name: 'Search candidates' })).toHaveValue('a');
  await expect.poll(() => area.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
});
