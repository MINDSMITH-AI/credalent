import { readFile } from 'node:fs/promises';
import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { approvedWorkspace } from './workspaces.ts';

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
  await expect(async () => {
    if (await showAll.isVisible()) await showAll.click({ timeout: 1000 });
    await expect(showAll).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  // "Select all N shown" is the header's checkbox, not a candidate.
  const onPage = await table.getByRole('checkbox', { name: /^Select (?!all)/ }).count();
  expect(onPage).toBeGreaterThan(0);

  const link = page.getByRole('link', { name: 'Export CSV' });
  await expect(link).toHaveAttribute('href', /^\/app\/jobs\/[0-9a-f-]{36}\/ranking\/export$/);
  await expectAccessibleInBothThemes(page);

  // The keyboard path: focus the link and press Enter.
  await link.focus();
  await expect(link).toBeFocused();
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  expect(download.suggestedFilename()).toMatch(/^ranking-[0-9a-f-]{36}-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = (await readFile(await download.path(), 'utf8')).replace(/^﻿/, '');
  const lines = text.split('\r\n').slice(0, -1);
  expect(lines[0]).toMatch(/^"Rank","Candidate",/);
  expect(lines[1]).toBe('"Ranking orders attention. Nobody is rejected by it."');
  expect(lines.length - 2).toBe(onPage);
  expect(text).not.toMatch(/@|\+\d{6}/);
});

// Scenario: A job with no candidates still offers Export CSV, and the file holds the header and the intro line only.
test('Scenario: An empty job offers Export CSV, by keyboard, with the header and the intro line only', async ({
  page,
}) => {
  const stamp = Date.now();
  const email = `ayesha+rankexport-${stamp}@example.com`;
  const made = await approvedWorkspace(email, `Ranking export ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  let jobId = '';
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      ({ id: jobId } = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic e2e job with no applicants.',
        synthetic: true,
      }));
    });
  } finally {
    await db.$client.end();
  }
  await signIn(page, { email });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  const link = page.getByRole('link', { name: 'Export CSV' });
  await expect(link).toBeVisible();
  await expectAccessibleInBothThemes(page);
  await link.focus();
  await expect(link).toBeFocused();
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  const text = (await readFile(await download.path(), 'utf8')).replace(/^\uFEFF/, '');
  expect(text.split('\r\n').slice(0, -1)).toHaveLength(2);
});
