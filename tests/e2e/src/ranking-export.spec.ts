import { readFile } from 'node:fs/promises';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-209: "Export CSV" on the ranking of AP's workspace "Demo" (seed.ts), Senior AI Engineer. The file holds every
// candidate the page lists, in ranking order, with no contact detail. Scores are not asserted: the seed's figures move;
// the figures, their bases and the empty and unassessed files are unit-tested (rankingCsv.test.ts). The role scope and
// the audit row are on PostgreSQL (tests/integration/src/audit-trail-pilot.test.ts); who is offered the link and the
// refusal are loadRanking.test.ts and route.test.ts.
test('Scenario: The export lists every candidate the ranking shows, without contact details', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  // The heading counts the assessed, and the one under the table everyone else on the job. The file holds both.
  await expect(table.getByRole('row').nth(1)).toBeVisible();
  const heading = await page.getByRole('heading', { name: /^\d+ assessed for this job/ }).textContent();
  const others = await page.getByRole('heading', { name: /^\d+ not assessed yet$/ }).textContent();
  const total = Number(heading?.match(/^\d+/)?.[0]) + Number(others?.match(/^\d+/)?.[0]);
  expect(total).toBeGreaterThan(0);

  const link = page.getByRole('link', { name: 'Export CSV' });
  await expect(link).toHaveAttribute('href', /^\/app\/jobs\/[0-9a-f-]{36}\/ranking\/export$/);
  await expectAccessible(page);

  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  expect(download.suggestedFilename()).toMatch(/^ranking-[0-9a-f-]{36}-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = (await readFile(await download.path(), 'utf8')).replace(/^﻿/, '');
  const lines = text.split('\r\n').slice(0, -1);
  expect(lines[0]).toMatch(/^"Rank","Candidate",/);
  expect(lines[1]).toBe('"Ranking orders attention. Nobody is rejected by it."');
  expect(lines.length - 2).toBe(total);
  expect(text).not.toMatch(/@|\+\d{6}/);
});
