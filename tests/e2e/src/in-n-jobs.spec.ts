import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-527: "In N jobs" is one figure on Candidates, the Inbox, All people and the profile's "Across your jobs".
// Rana Khoury (synthetic) has a live application on two jobs (assessed on one, new on the other) and a removed one on a
// third: each screen says 2, in a workspace of this spec's own.
const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

let creator: string;
let first: string;
let personId: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `ap+in-n-jobs-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `In N jobs ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx: WorkspaceContext) => {
      const applications = [];
      for (const [i, title] of ['Senior AI Engineer', 'Staff Backend Engineer', 'Data Engineer'].entries()) {
        const job = await jobs.createJob(ctx, {
          title,
          jobType: 'ai_llm_engineering',
          description: `${title}, synthetic e2e job for one "In N jobs" figure.`,
          synthetic: true,
        });
        const saved = await jobs.saveRubric(ctx, job.id, {
          successStatement: 'Ships reliable features.',
          competencies: [competency('Python service engineering', 60), competency('Retrieval and evaluation', 40)],
        });
        const sent = await jobs.submitRubric(ctx, saved.id);
        await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
        // The same CV hash on every job: one person.
        const application = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: 'Rana Khoury',
            identifiers: [{ type: 'cv_hash', value: `${stamp}7`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        applications.push({ job, application });
        if (i === 0) {
          first = job.id;
          personId = application.personId;
          const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, made.workspaceId, job.id);
          if (!rubric) throw new Error('The rubric was not approved.');
          await evidence.recordEvidence(ctx, {
            candidateId: personId,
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
                competencies: [{ jobId: job.id, competencyId: rubric.competencies[0]?.id ?? '', level: 5 }],
              },
            ],
            synthetic: true,
          });
          await assessment.assessCandidate(ctx, {
            candidateId: personId,
            jobId: job.id,
            rubric: { versionId: rubric.id, competencies: rubric.competencies },
            evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
          });
        }
      }
      // The third application is removed by a person, with a reason.
      const removed = applications[2]?.application.applicationId;
      if (!removed) throw new Error('No third application.');
      // Set as a removal leaves the row (the app wires removal through the ranking's own action).
      await ctx.tx.execute(sql`update intake.application set removed_from_stage = stage, stage = 'removed',
        removed_by = ${made.creatorUserId}, removed_at = now(), removal_reason = 'wrong_cv' where id = ${removed}`);
    });
  } finally {
    await db.$client.end();
  }
});

test('Scenario: A person with live applications on 2 jobs and a removed one on a third reads 2 jobs everywhere', async ({
  page,
}) => {
  await signIn(page, { email: creator });
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  // Candidates: assessed on the first job, with a live application on the second.
  await page.goto('/app/candidates');
  await expect(row('Rana Khoury').getByText('In 2 jobs')).toBeVisible();
  await expectAccessible(page);
  // Inbox: her new application on the second job; the first is assessed, the third removed.
  await page.goto('/app/inbox');
  await expect(page.getByText('Applied to 2 jobs')).toBeVisible();
  // All people: three places, the removed one listed but not counted.
  await page.goto('/app/candidates?view=all');
  await expect(row('Rana Khoury').getByText('In 2 jobs')).toBeVisible();
  // The profile's "Across your jobs": applied to 2 of the 3 jobs, the removed one still listed.
  await page.goto(`/app/candidates/${personId}?job=${first}`);
  await expect(page.getByText('Applied to 2 of 3 jobs.')).toBeVisible();
});
