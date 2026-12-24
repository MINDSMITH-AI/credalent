import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, openCard } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-133, a step of J2: "Also submitted by another applicant" on the evidence cards, in this spec's own workspace
// (not seed.ts: a flag on the demo ranking's Maria Santos and Omar Al Suwaidi would change the cards and the matrix other
// specs read). Ayesha Perera (admin), a Senior AI Engineer job with an approved scoring guide, and two applicants
// scored by `assessCandidate`: Maria Santos's write-up "Retrieval evaluation harness" (14 Nov 2026) and Omar Al
// Suwaidi's near-identical "Evaluating retrieval" (16 Nov 2026), which the evidence module flags. Synthetic text only.
test.describe.configure({ mode: 'serial' });

let creator: string;
let workspaceId: string;
let jobId: string;
const people: Record<string, string> = {};

const METRICS = ['recall', 'precision', 'latency', 'cost', 'drift', 'coverage', 'labels', 'queries', 'passages'];
const writeUp = (title: string) =>
  `${title}\n${Array.from(
    { length: 64 },
    (_, i) =>
      `In week ${i + 1} the harness measured ${METRICS[i % 9]} against ${METRICS[(i * 4 + 1) % 9]} over ${((i * 7) % 50) + 3} merchant questions.`,
  ).join(' ')}`;
test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `ayesha+duplicates-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Meridian Talent ${stamp}`);
  workspaceId = made.workspaceId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the duplicate source note.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [
          {
            name: 'Retrieval and evaluation',
            evidenceExpected: 'Evidence of retrieval and evaluation',
            weightPercent: 100,
            levelNeeded: 3,
            type: 'mandatory',
            origin: 'from_description',
          },
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, made.workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const competencyId = rubric.competencies[0]?.id ?? '';
      for (const [i, [name, label, text, day]] of (
        [
          ['Maria Santos', 'Retrieval evaluation harness', writeUp('Retrieval evaluation harness'), 14],
          ['Omar Al Suwaidi', 'Evaluating retrieval', writeUp('Evaluating retrieval'), 16],
        ] as const
      ).entries()) {
        const { personId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        people[name] = personId;
        await evidence.recordEvidence(ctx, {
          candidateId: personId,
          source: {
            kind: 'portal_submission',
            label,
            url: null,
            blobFileId: null,
            capturedAt: new Date(Date.UTC(2026, 10, day, 8)),
            checkedAt: null,
            checkMethod: null,
          },
          items: [
            {
              excerpt: text.split('\n')[1]?.slice(0, 60) ?? label,
              excerptSpan: null,
              provenance: 'submitted',
              strength: 'medium',
              limit: 'Shows the write-up, not who did the work.',
              competencies: [{ jobId: job.id, competencyId, level: 3 }],
            },
          ],
          synthetic: true,
          text,
        });
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
      }
    });
  } finally {
    await db.$client.end();
  }
});

const card = (page: Page) => page.getByRole('article', { name: /^Retrieval and evaluation/ });
const note = (page: Page) =>
  card(page).getByRole('listitem').filter({ hasText: 'Also submitted by another applicant' });

async function openProfile(page: Page, name: string) {
  await page.goto(`/app/candidates/${people[name]}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 15_000 });
  // AIV-P1-257: a competency is collapsed until opened; the note sits with its sources.
  await openCard(page, 'Retrieval and evaluation');
}

/** The audit entries of the workspace's resolved flags, as stored. */
async function resolvedEntries() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    // Under row-level security, as the app reads it: the workspace's entries only.
    const rows = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ n: string }>(sql`select count(*) as n from audit.entry where action = 'evidence.flag_resolved'`),
    );
    return Number(rows[0]?.n);
  } finally {
    await db.$client.end();
  }
}

test("Scenario: Resolving is a person's choice, recorded with a reason", async ({ page }) => {
  const reason = 'Shared group project';
  await signIn(page, { email: creator });
  await openProfile(page, 'Omar Al Suwaidi');
  const before = await resolvedEntries();
  // The flag cites the other applicant's source, by opaque ids only.
  await expect(
    note(page).getByRole('link', {
      name: 'Write-up “Retrieval evaluation harness” from Maria Santos, 14 November 2026',
    }),
  ).toHaveAttribute('href', `/app/candidates/${people['Maria Santos']}?job=${jobId}`);
  const dialog = page.getByRole('dialog', { name: 'Resolve: also submitted by another applicant' });
  // Retried until React has hydrated: before that, a press on the button does nothing.
  await expect(async () => {
    await note(page).getByRole('button', { name: 'Resolve' }).click();
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expectAccessible(page);
  await dialog.getByRole('radio', { name: reason }).check();
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden();
  await expect(note(page)).toContainText(`Resolved: ${reason}`);
  expect(await resolvedEntries()).toBe(before + 1);

  await openProfile(page, 'Maria Santos');
  await expect(note(page)).toContainText(`Resolved: ${reason}`);
});
