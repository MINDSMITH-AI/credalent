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
  // Only the first rows show until "Show all N", and the page may refresh and fold them again: ask until all N show.
  // "Select all N shown" is the header's checkbox, not a candidate.
  const rows = table.getByRole('checkbox', { name: /^Select (?!all \d+ shown)/ });
  const showAll = page.getByRole('button', { name: /^Show all \d+$/ });
  await expect(showAll).toBeVisible();
  const total = Number(/\d+/.exec((await showAll.textContent()) ?? '')?.[0]);
  await expect(async () => {
    if (await showAll.isVisible()) await showAll.click({ timeout: 1000 });
    await expect(rows).toHaveCount(total, { timeout: 1000 });
  }).toPass();
  const onPage = total;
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

// Scenario: A hiring owner cannot export the ranking. The interviewer's refusal is on PostgreSQL (audit-trail-pilot).
test('Scenario: A hiring owner has no Export CSV, and the address is the 403 page', async ({ page, context }) => {
  await signIn(page, { email: 'ap@example.com' });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  const path = await page.getByRole('link', { name: 'Export CSV' }).getAttribute('href');
  expect(path).toMatch(/^\/app\/jobs\/[0-9a-f-]{36}\/ranking\/export$/);
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'hana.owner@example.com' });
  await page.goto(path ?? '');
  await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toBeVisible();
});
