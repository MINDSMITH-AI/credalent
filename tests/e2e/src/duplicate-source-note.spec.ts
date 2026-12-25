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

      // AIV-P2-063: a third applicant whose two sources are flagged as contradicting. The flag is written as a mapping
      // run stores it, so no model is called.
      const { personId: sara } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: 'Sara Al Qahtani',
          identifiers: [{ type: 'cv_hash', value: `${stamp}2`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
      people['Sara Al Qahtani'] = sara;
      const items: string[] = [];
      for (const [label, excerpt] of [
        ['Design note', 'Sara designed the retrieval API alone.'],
        ['Review note', 'The retrieval API was designed by another team.'],
      ] as const) {
        const { itemIds } = await evidence.recordEvidence(ctx, {
          candidateId: sara,
          source: {
            kind: 'document',
            label,
            url: null,
            blobFileId: null,
            capturedAt: new Date(Date.UTC(2026, 10, 18, 8)),
            checkedAt: null,
            checkMethod: null,
          },
          items: [
            {
              excerpt,
              excerptSpan: null,
              provenance: 'submitted',
              strength: 'medium',
              limit: 'Shows the note, not who did the work.',
              competencies: [{ jobId: job.id, competencyId, level: 3 }],
            },
          ],
          synthetic: true,
        });
        items.push(itemIds[0] ?? '');
      }
      const mappingId = crypto.randomUUID();
      await ctx.tx.execute(sql`insert into evidence.mapping
        (id, workspace_id, candidate_id, job_id, rubric_version_id, prompt_version, model, changes, created_at)
        values (${mappingId}, ${made.workspaceId}, ${sara}, ${job.id}, ${rubric.id}, 'e2e', 'e2e', '[]', now())`);
      await ctx.tx.execute(sql`insert into evidence.comparison
        (id, workspace_id, candidate_id, job_id, mapping_id, competency_id, item_id, other_item_id, outcome, method,
         created_at)
        values (${crypto.randomUUID()}, ${made.workspaceId}, ${sara}, ${job.id}, ${mappingId}, ${competencyId},
         ${items[0]}, ${items[1]}, 'contradiction', 'ai', now())`);
      await assessment.assessCandidate(ctx, {
        candidateId: sara,
        jobId: job.id,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, sara, job.id),
      });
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

/** The audit entries of one action in the workspace, as stored. */
async function resolvedEntries(action = 'evidence.flag_resolved') {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    // Under row-level security, as the app reads it: the workspace's entries only.
    const rows = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ n: string }>(sql`select count(*) as n from audit.entry where action = ${action}`),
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

test('Scenario: A flagged contradiction stays visible, and resolving it is a recorded decision', async ({ page }) => {
  await signIn(page, { email: creator });
  await page.goto(`/app/candidates/${people['Sara Al Qahtani']}?job=${jobId}`);
  const row = card(page);
  await expect(row.getByText('Contradiction flagged: needs a person’s check')).toBeVisible({ timeout: 15_000 });
  await expect(row.getByText('Sara designed the retrieval API alone.')).toBeVisible();
  await expect(row.getByText('The retrieval API was designed by another team.')).toBeVisible();

  const dialog = page.getByRole('dialog', { name: 'Resolve the contradiction' });
  // Retried until React has hydrated.
  await expect(async () => {
    await row.getByRole('button', { name: 'Resolve contradiction' }).click();
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expectAccessible(page);
  // "Both stand" queues no new mapping run, so the resolved pair is what the next read shows.
  await dialog.getByRole('radio', { name: 'Both stand' }).check();
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Synthetic: two parts of one piece of work.');
  await dialog
    .getByRole('textbox', { name: 'What this evidence still does not show' })
    .fill('Who designed which part.');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByText('Contradiction checked by a person')).toBeVisible();
  expect(await resolvedEntries('evidence.contradiction_resolved')).toBe(1);
});
