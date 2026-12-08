import { readFile } from 'node:fs/promises';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';

// AIV-P1-209: "Export CSV" on the ranking of AP's workspace "Demo" (seed.ts), Senior AI Engineer. The file holds every
// candidate the page lists, in ranking order, with no contact detail. Scores are not asserted: the seed's figures move;
// the figures and their bases are unit-tested (rankingCsv.test.ts). The role scope and the audit row are on PostgreSQL
// (tests/integration/src/audit-trail-pilot.test.ts); the route's order of work is route.test.ts.
test('Scenario: The export lists every candidate the ranking shows, without contact details', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Senior AI Engineer: Ranking · Credalent');
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  // Only the first rows show until "Show all N": count them all. A click before hydration is lost, so retry.
  const showAll = page.getByRole('button', { name: /^Show all \d+$/ });
  if (await showAll.isVisible()) await expect(() => showAll.click({ timeout: 1000 })).toPass();
  await expect(showAll).toHaveCount(0);
  const onPage = await table.getByRole('checkbox', { name: /^Select / }).count();
  expect(onPage).toBeGreaterThan(0);

  const link = page.getByRole('link', { name: 'Export CSV' });
  await expect(link).toHaveAttribute('href', /^\/app\/jobs\/[0-9a-f-]{36}\/ranking\/export$/);
  await expectAccessibleInBothThemes(page);

  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  expect(download.suggestedFilename()).toMatch(/^ranking-[0-9a-f-]{36}-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = (await readFile(await download.path(), 'utf8')).replace(/^﻿/, '');
  const lines = text.split('\r\n').slice(0, -1);
  expect(lines[0]).toMatch(/^"Rank","Candidate",/);
  expect(lines[1]).toBe('"Ranking orders attention. Nobody is rejected by it."');
  expect(lines.length - 2).toBe(onPage);
  expect(text).not.toMatch(/@|\+\d{6}/);
});
