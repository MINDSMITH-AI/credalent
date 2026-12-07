import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-275, J2 step 2 (read on step 4's profile) on "Candidate at a glance" (board S.4): Lukas Schmidt answered an evidence request with a
// document that disagrees with his CV line. Both stay cited as claims under "Contradiction: check", never "No evidence
// is cited", until a person resolves it. A workspace of its own; the open contradiction is the row a mapping run stores.

let creator: string;
let workspaceId: string;
let jobId: string;
let lukas: string;
const CV_LINE = 'Led a team of 4 engineers that built the checkout end-to-end suite';
const DOC_LINE = 'The checkout end-to-end suite was built by a team of 9 engineers';

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+contradiction-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Contradiction check ${stamp}`);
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
    const { approvedRubric } = createApprovedRubricReads();
    await workspaces.withWorkspace({ userId: made.creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior QA Automation Engineer',
        jobType: 'qa_test_automation',
        description: 'Senior QA Automation Engineer, synthetic e2e job for a contradiction to check.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Keeps the checkout suite green.',
        competencies: [competency('End-to-end testing', 60), competency('API testing', 40)],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const e2e = rubric.competencies.find((c) => c.name === 'End-to-end testing')?.id ?? '';
      ({ personId: lukas } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: 'Lukas Schmidt',
          identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      }));
      const itemIds: string[] = [];
      for (const [kind, label, excerpt, level] of [
        ['cv', 'CV', CV_LINE, 3],
        ['portal_submission', 'e2e-approach.docx', DOC_LINE, 2],
      ] as const) {
        const recorded = await evidence.recordEvidence(ctx, {
          candidateId: lukas,
          source: {
            kind,
            label,
            url: null,
            blobFileId: null,
            capturedAt: new Date('2026-12-06T08:00:00.000Z'),
            checkedAt: null,
            checkMethod: null,
          },
          items: [
            {
              excerpt,
              excerptSpan: null,
              provenance: 'claim',
              strength: 'supporting',
              limit: 'A claim until a document or a second source supports it.',
              competencies: [{ jobId: job.id, competencyId: e2e, level }],
            },
          ],
          synthetic: true,
        });
        itemIds.push(...recorded.itemIds);
      }
      // The open contradiction a mapping run stores when his answer disagrees with his CV (AIV-P1-029, AIV-P1-275).
      const [run] = await ctx.tx.execute<{ id: string }>(sql`insert into evidence.mapping (id, workspace_id,
        candidate_id, job_id, rubric_version_id, prompt_version, model, changes, created_at)
        values (gen_random_uuid(), ${workspaceId}, ${lukas}, ${job.id}, ${rubric.id}, 'evidence.mapToCompetency@6',
        'gpt-4.1-mini', '[]'::jsonb, now()) returning id`);
      await ctx.tx.execute(sql`insert into evidence.comparison (id, workspace_id, candidate_id, job_id, mapping_id,
        competency_id, item_id, other_item_id, outcome, method, created_at)
        values (gen_random_uuid(), ${workspaceId}, ${lukas}, ${job.id}, ${run?.id}, ${e2e}, ${itemIds[0]},
        ${itemIds[1]}, 'contradiction', 'numeric_precheck', now())`);
      await assessment.assessCandidate(ctx, {
        candidateId: lukas,
        jobId: job.id,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, lukas, job.id),
      });
    });
  } finally {
    await db.$client.end();
  }
});

test.describe.configure({ mode: 'serial' });

for (const theme of themes) {
  test(`Scenario: A submission that disagrees with the CV is shown as a contradiction to check (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: creator });
    await page.goto(`/app/candidates/${lukas}?job=${jobId}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('heading', { level: 1, name: 'Lukas Schmidt', exact: true })).toBeVisible();
    const row = page.getByRole('article', { name: 'End-to-end testing' });
    await expect(row.getByText('Contradiction: check', { exact: true })).toBeVisible();
    await expect(row.getByText('No evidence is cited for this competency yet.')).toHaveCount(0);
    // By keyboard: open the competency, and both sides are cited, each with its source.
    await row.getByRole('button', { name: 'Show the evidence for End-to-end testing' }).focus();
    await page.keyboard.press('Enter');
    await expect(row.getByText(CV_LINE)).toBeVisible();
    await expect(row.getByText(DOC_LINE)).toBeVisible();
    const sources = row.getByRole('list', { name: 'Sources' });
    await expect(sources.getByText('CV', { exact: true })).toBeVisible();
    await expect(sources.getByText('e2e-approach.docx', { exact: true })).toBeVisible();
    await expectAccessible(page);
  });
}
