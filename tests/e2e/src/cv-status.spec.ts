import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import type { Db } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import type { EvidenceContract } from '@credalent/evidence';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-165 §7 and §11, AIV-P1-134, AIV-P1-156, AIV-P1-136, AIV-P1-167: eight CVs added to "Senior AI Engineer" in this
// spec's own workspace (Ayesha Perera, admin; an approved scoring guide). Sara Al Qahtani is assessed; the other seven
// are unnamed applicants whose CVs are being read (A, cv-a.pdf), unreadable (B), failed (C), waiting for the AI allowance
// (D), read but not assessable (F, its mapping failed for good), refused by Azure's content filter (R), and read but
// with the mapping refused by the content filter (M). States are set in the database as the worker leaves them; no
// worker runs.
// The e2e server has storage (AIV-P1-214), so an unnamed applicant's profile is titled by the CV's file name (cv-a.pdf);
// its absence from the log is the mutation-checked test in loadRanking.test.ts. What each row and profile
// says for each state is tested in apps/web (Ranking.test.tsx, CandidateProfile.test.tsx).
// Serial: the refresh and the retry change A's and C's rows.
test.describe.configure({ mode: 'serial' });

let creator: string;
let creatorId: string;
let workspaceId: string;
let jobId: string;
const ids: Record<string, string> = {};
const sources: Record<string, string> = {};

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

/** The modules over the e2e database, and the creator's workspace transaction to run them in. */
function modules(db: Db, creatorUserId: string) {
  const audit = createAudit(db);
  const workspaces = createWorkspaces(db, audit);
  const jobs = createJobs(workspaces, audit);
  const applied = createCandidateJobResolver(jobs);
  return {
    jobs,
    intake: createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit),
    evidence: createEvidence(workspaces, audit, undefined, applied),
    assessment: createAssessment(workspaces, audit, jobs, undefined, applied),
    as: <T>(fn: (ctx: WorkspaceContext) => Promise<T>) =>
      workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, fn),
  };
}

/** Records one cited repository excerpt for the candidate and assesses them, as the worker would after mapping. */
async function assess(m: ReturnType<typeof modules>, ctx: WorkspaceContext, candidateId: string) {
  const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, jobId);
  if (!rubric) throw new Error('The rubric was not approved.');
  await m.evidence.recordEvidence(ctx, {
    candidateId,
    source: {
      kind: 'repository',
      label: 'rag-service',
      url: 'https://code.credalent.example/candidate/rag-service',
      blobFileId: null,
      capturedAt: new Date('2026-11-10T08:00:00.000Z'),
      checkedAt: new Date('2026-11-12T08:00:00.000Z'),
      checkMethod: 'Commit history',
    },
    items: [
      {
        excerpt: 'authored 301 of 340 commits',
        excerptSpan: null,
        provenance: 'corroborated',
        strength: 'strong',
        limit: 'Shows the code, not its use.',
        competencies: [{ jobId, competencyId: rubric.competencies[0]?.id ?? '', level: 5 }],
      },
    ],
    synthetic: true,
  });
  await m.assessment.assessCandidate(ctx, {
    candidateId,
    jobId,
    rubric: { versionId: rubric.id, competencies: rubric.competencies },
    evidence: await m.evidence.listEvidenceForCandidate(ctx, candidateId, jobId),
  });
}

/** A CV uploaded under `fileName` and its parse, left at `status` as the worker leaves it. */
async function cvAt(evidence: EvidenceContract, ctx: WorkspaceContext, key: string, status: string) {
  const fileId = crypto.randomUUID();
  await ctx.tx.execute(sql`insert into files.file (id, workspace_id, purpose, content_type, file_name, size_bytes,
    status, blob_path, uploaded_by, created_at) values (${fileId}, ${workspaceId}, 'cv', 'application/pdf',
    ${`cv-${key.toLowerCase()}.pdf`}, 2048, 'clean', ${`cvs/w/${workspaceId}/${fileId}`}, ${ctx.userId}, now())`);
  const { sourceId } = await evidence.requestCvParse(ctx, { candidateId: ids[key] ?? '', fileId, synthetic: true });
  await ctx.tx.execute(sql`update evidence.cv_parse set status = ${status} where source_id = ${sourceId}`);
  sources[key] = sourceId;
}

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `ap+cv-status-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `CV status ${stamp}`);
  workspaceId = made.workspaceId;
  creatorId = made.creatorUserId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const m = modules(db, made.creatorUserId);
    await m.as(async (ctx) => {
      const job = await m.jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for CV statuses.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await m.jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [competency('Python service engineering', 60), competency('Retrieval and evaluation', 40)],
      });
      const sent = await m.jobs.submitRubric(ctx, saved.id);
      await m.jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      for (const [i, key] of ['Sara', 'A', 'B', 'C', 'D', 'F', 'R', 'M'].entries()) {
        const { personId } = await receiveConfirmed(m.intake, ctx, {
          jobId: job.id,
          person: {
            displayName: key === 'Sara' ? 'Sara Al Qahtani' : 'Unnamed applicant',
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        ids[key] = personId;
      }
      await assess(m, ctx, ids['Sara'] ?? '');
      // Sara's CV was parsed before link reading existed: "Re-read CV and links" is offered on her row (AIV-P1-703).
      await cvAt(m.evidence, ctx, 'Sara', 'parsed');
      await cvAt(m.evidence, ctx, 'A', 'pending');
      await cvAt(m.evidence, ctx, 'B', 'unreadable');
      await cvAt(m.evidence, ctx, 'C', 'failed');
      await cvAt(m.evidence, ctx, 'D', 'waiting');
      await cvAt(m.evidence, ctx, 'F', 'parsed');
      await cvAt(m.evidence, ctx, 'R', 'refused');
      await cvAt(m.evidence, ctx, 'M', 'parsed');
      await ctx.tx.execute(sql`insert into evidence.mapping_failure (workspace_id, candidate_id, job_id, failed_at)
        values (${workspaceId}, ${ids['F']}, ${jobId}, now())`);
      await ctx.tx
        .execute(sql`insert into evidence.mapping_failure (workspace_id, candidate_id, job_id, failed_at, reason)
        values (${workspaceId}, ${ids['M']}, ${jobId}, now(), 'refused')`);
    });
  } finally {
    await db.$client.end();
  }
});

const table = (page: Page) => page.getByRole('table', { name: 'Ranked candidates' });
const row = (page: Page, name: string) => table(page).getByRole('row').filter({ hasText: name });
// AIV-P1-322: the applicants not assessed yet are named under the table, each with where its CV is.
const waiting = (page: Page) => page.getByRole('table', { name: 'Not assessed yet' });
const item = (page: Page, text: string) => waiting(page).getByRole('row').filter({ hasText: text });

async function openRanking(page: Page) {
  await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent', { timeout: 15_000 });
  // Every applicant is on the page: the assessed in the table, the rest named under it. Not "Reading the CV…": later
  // tests of this serial file have scored that CV, so no line says it any more.
  await expect(async () => {
    const all = (await table(page).getByRole('row').count()) - 1 + (await waiting(page).locator('tbody tr').count());
    expect(all).toBe(8);
  }).toPass();
}

test('Scenario: The ranking and an open profile refresh on their own when CV A finishes scoring', async ({
  page,
  context,
}) => {
  await openRanking(page);
  await expectAccessible(page);
  const profile = await context.newPage();
  await profile.goto(`/app/candidates/${ids['A']}?job=${jobId}`);
  await expect(profile.getByRole('heading', { level: 1 })).toHaveText('cv-a.pdf');
  await expect(profile.getByText('Reading the CV…')).toBeVisible();
  // AIV-P1-705: the Evidence step shows who is waiting, apart from the assessed.
  const evidence = await context.newPage();
  await evidence.goto(`/app/jobs/${jobId}/evidence`);
  const unread = evidence.getByRole('table', { name: 'Applicants whose CV is not read yet' });
  await expect(unread.getByText('Reading CV…')).toHaveCount(1);

  // The worker reads the CV, names the applicant and assesses them, while both pages stay open.
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const m = modules(db, creatorId);
    await m.as(async (ctx) => {
      await ctx.tx.execute(sql`update evidence.cv_parse set status = 'parsed' where source_id = ${sources['A']}`);
      await ctx.tx.execute(sql`update candidates.person set display_name = 'Daniel Novak' where id = ${ids['A']}`);
      await assess(m, ctx, ids['A'] ?? '');
    });
  } finally {
    await db.$client.end();
  }

  // No reload: each page refreshes itself while a CV is read.
  await expect(page.getByText(/^Showing 2 of 2$/)).toBeVisible({ timeout: 20_000 });
  await expect(row(page, 'Daniel Novak').getByRole('img', { name: /backed by evidence/ })).toBeVisible();
  await expect(page.getByText(/^Assessing \d+ CVs?$/)).toHaveCount(0);
  await expect(profile.getByRole('heading', { level: 1 })).toHaveText('Daniel Novak', { timeout: 20_000 });
  await expect(profile.getByText(/backed by evidence/).first()).toBeVisible();
  await expect(evidence.getByRole('button', { name: /Daniel Novak/ }).first()).toBeVisible({ timeout: 20_000 });
  await expect(unread.getByText('Reading CV…')).toHaveCount(0);
});

test('Scenario: "Try again" on a failed CV, by keyboard, reads that CV again', async ({ page }) => {
  await openRanking(page);
  const failed = 'We could not read this CV. Try again.';
  await item(page, failed)
    .getByRole('button', { name: /^Try again/ })
    .focus();
  await page.keyboard.press('Enter');
  await expect(item(page, failed)).toHaveCount(0);
  await expect(item(page, 'Reading the CV…')).toHaveCount(1);
  await expect(waiting(page).getByRole('button', { name: /^Try again for / })).toHaveCount(1);
});

test('Scenario: "Re-assess" on a scored row, by keyboard, queues a new assessment for that candidate only', async ({
  page,
}) => {
  await openRanking(page);
  const name = 'Sara Al Qahtani';
  const menu = row(page, name).getByRole('button', { name: `More actions for ${name}` });
  await expect(async () => {
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(row(page, name).getByRole('menuitem', { name: `Re-assess ${name}’s evidence` })).toBeVisible({
      timeout: 1000,
    });
  }).toPass();
  await row(page, 'Sara Al Qahtani').getByRole('menuitem', { name: 'Re-assess Sara Al Qahtani’s evidence' }).focus();
  await page.keyboard.press('Enter');
  await expect(row(page, 'Sara Al Qahtani').getByText(/^Assessing the evidence again/)).toBeVisible();
  // Her score stays until a new assessment lands; no worker runs here.
  await expect(row(page, 'Sara Al Qahtani').getByRole('img', { name: /backed by evidence/ })).toBeVisible();

  const db = createDb(databaseUrl, { max: 1 });
  try {
    const queued = await createWorkspaces(db, createAudit(db)).withWorkspace(
      { userId: creatorId },
      workspaceId,
      (ctx) =>
        ctx.tx.execute(sql`select payload->>'candidateId' as candidate from evidence.outbox
          where type = 'EvidenceMappingRequested.v1' and payload->>'jobId' = ${jobId}`),
    );
    expect(queued.map((r) => r['candidate'])).toEqual([ids['Sara']]);
  } finally {
    await db.$client.end();
  }
});

test('Scenario: "Re-read CV and links" previews first, then reads that candidate\'s CV again (AIV-P1-703)', async ({
  page,
}) => {
  await openRanking(page);
  const name = 'Sara Al Qahtani';
  const menu = row(page, name).getByRole('button', { name: `More actions for ${name}` });
  await expect(async () => {
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(row(page, name).getByRole('menuitem', { name: `Re-read ${name}’s CV and links` })).toBeVisible({
      timeout: 1000,
    });
  }).toPass();
  await row(page, name)
    .getByRole('menuitem', { name: `Re-read ${name}’s CV and links` })
    .focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: `Re-read ${name}’s CV and its links` });
  await expect(dialog).toBeVisible();
  // The file was never stored here, so only the read itself can count its links.
  await expect(dialog.getByText(/The number shows once it is read\./)).toBeVisible();
  await dialog.getByRole('button', { name: 'Re-read' }).click();
  await expect(row(page, name).getByText('Reading the CV again…')).toBeVisible();

  const db = createDb(databaseUrl, { max: 1 });
  try {
    const parses = await createWorkspaces(db, createAudit(db)).withWorkspace(
      { userId: creatorId },
      workspaceId,
      (ctx) => ctx.tx.execute(sql`select status from evidence.cv_parse where candidate_id = ${ids['Sara']}`),
    );
    expect(parses.map((r) => r['status'])).toEqual(['pending']);
    // The worker reads it and queues two links; the open page says so without a reload.
    await createWorkspaces(db, createAudit(db)).withWorkspace({ userId: creatorId }, workspaceId, (ctx) =>
      ctx.tx.execute(sql`update evidence.cv_parse set status = 'parsed', reread = false, links_queued = 2
        where source_id = ${sources['Sara']}`),
    );
    await expect(row(page, name).getByText('CV read again. 2 links queued.')).toBeVisible({ timeout: 20_000 });
  } finally {
    await db.$client.end();
  }
});

// AIV-P1-496 (follow-up, #1532): "Assess fully" for one candidate whose CV is read and who has none. Last in this
// serial file: D's CV was waiting for the AI allowance above, and the other seven people stay as the counts above read.
test('Scenario: A CV that is read and not assessed can be assessed fully, after a preview', async ({ page }) => {
  const db = createDb(databaseUrl, { max: 1 });
  const queuedForD = () =>
    createWorkspaces(db, createAudit(db)).withWorkspace({ userId: creatorId }, workspaceId, async (ctx) => {
      const rows = await ctx.tx.execute(sql`select 1 from evidence.outbox where type = 'EvidenceMappingRequested.v1'
        and payload->>'candidateId' = ${ids['D']} and payload->>'jobId' = ${jobId}`);
      return rows.length;
    });
  try {
    // The worker read D's CV; no assessment has run.
    await createWorkspaces(db, createAudit(db)).withWorkspace({ userId: creatorId }, workspaceId, (ctx) =>
      ctx.tx.execute(sql`update evidence.cv_parse set status = 'parsed' where source_id = ${sources['D']}`),
    );
    await openRanking(page);
    // Only D is read and not assessed (the others failed, were refused or are being read, or are scored).
    const run = page.getByRole('button', { name: /^Assess fully: / });
    await expect(run).toHaveCount(1);
    await run.focus();
    await page.keyboard.press('Enter');
    const preview = page.getByRole('dialog', { name: /^Assess 1 person fully for this job/ });
    expect(await queuedForD()).toBe(0);
    // Confirm: exactly one request for D, and the row says so.
    await preview.getByRole('button', { name: 'Assess fully' }).click();
    await expect(page.getByText('Assessment started. The row updates when it is done.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Assess fully: / })).toHaveCount(0);
    expect(await queuedForD()).toBe(1);
  } finally {
    await db.$client.end();
  }
});
