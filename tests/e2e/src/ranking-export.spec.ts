import { readFile } from 'node:fs/promises';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createIntake } from '@credalent/intake/composition';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-209: "Export CSV" on the ranking of AP's workspace "Demo" (seed.ts), Senior AI Engineer. The file holds every
// candidate the page lists, in ranking order, with no contact detail. Scores are not asserted: the seed's figures move;
// the figures and their bases are unit-tested (rankingCsv.test.ts). The role scope and the audit row are on PostgreSQL
// (tests/integration/src/audit-trail-pilot.test.ts); the route's order of work is route.test.ts.
test('Scenario: The export lists every candidate the ranking shows, without contact details', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  // Every assessed candidate is a table row; the ones not assessed yet are named in the list under it. The file holds both.
  // "Select all N shown" is the header's checkbox, not a candidate.
  const rows = table.getByRole('checkbox', { name: /^Select (?!all \d+ shown)/ });
  await expect(rows.first()).toBeVisible();
  const unassessed = page.getByRole('list', { name: 'Not assessed yet' }).getByRole('listitem');
  const total = (await rows.count()) + (await unassessed.count());
  expect(total).toBeGreaterThan(0);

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
  expect(lines.length - 2).toBe(total);
  expect(text).not.toMatch(/@|\+\d{6}/);
});

// A workspace of its own: a job with no applicants, and a hiring owner granted that job, so the refusal below is the
// export's own and not the job scope's.
let admin: string;
let owner: string;
let jobId: string;
let applicantJobId: string;
test.beforeAll(async () => {
  const stamp = Date.now();
  admin = `ayesha+rankexport-${stamp}@example.com`;
  owner = `hassan+rankexport-${stamp}@example.com`;
  const made = await approvedWorkspace(admin, `Ranking export ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const ownerId = await syntheticUser(db, owner);
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      await ctx.tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${made.workspaceId}, ${ownerId}, 'hiring_owner', 'active')`,
      );
      ({ id: jobId } = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic e2e job with no applicants.',
        synthetic: true,
      }));
      await workspaces.grantJobAccess(ctx, { userId: ownerId, jobId });
      // One application and no assessment: before the first pass, or while the scoring guide awaits approval.
      ({ id: applicantJobId } = await jobs.createJob(ctx, {
        title: 'Platform Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic e2e job with one applicant, not assessed.',
        synthetic: true,
      }));
      await receiveConfirmed(intake, ctx, {
        jobId: applicantJobId,
        person: {
          displayName: 'Hala Saleh',
          identifiers: [{ type: 'cv_hash', value: `${Date.now()}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
    });
  } finally {
    await db.$client.end();
  }
});

// Scenario: A job with no candidates still offers Export CSV, and the file holds the header and the intro line only.
test('Scenario: An empty job offers Export CSV, by keyboard, with the header and the intro line only', async ({
  page,
}) => {
  await signIn(page, { email: admin });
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

// Scenario: A job with applicants and none assessed yet still offers Export CSV; the file names each, not yet assessed.
test('Scenario: A job with applicants and no assessment offers Export CSV, one row, "Not yet available"', async ({
  page,
}) => {
  await signIn(page, { email: admin });
  await page.goto(`/app/jobs/${applicantJobId}/candidates`);
  const link = page.getByRole('link', { name: 'Export CSV' });
  await expect(link).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  const text = (await readFile(await download.path(), 'utf8')).replace(/^\uFEFF/, '');
  const lines = text.split('\r\n').slice(0, -1);
  expect(lines).toHaveLength(3);
  expect(lines[2]).toMatch(/^"Not yet available","Hala Saleh","Not yet available"/);
});

// Scenario: A hiring owner granted the job has no Export CSV, and the address is the 403 page. The interviewer's
// refusal is on PostgreSQL (audit-trail-pilot).
test('Scenario: A hiring owner on the job has no Export CSV, and the address is the 403 page', async ({ page }) => {
  await signIn(page, { email: owner });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  // They see the job, so what follows is the export's own refusal.
  await expect(page.getByRole('heading', { level: 1, name: 'Senior AI Engineer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Export CSV' })).toHaveCount(0);
  await page.goto(`/app/jobs/${jobId}/ranking/export`);
  await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toBeVisible();
});
