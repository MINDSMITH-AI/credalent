import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-285 (owner decision, 6 Dec 2026), J2 step 2 read on "Candidate at a glance" (board S.4): one CV sentence of
// Lukas Schmidt's is cited for End-to-end testing and API testing. It widens "up to" for End-to-end testing only; API
// testing still shows it, "Same CV line as End-to-end testing: counted once". A workspace of its own.

let creator: string;
let jobId: string;
let lukas: string;
const LINE = 'Built the end-to-end suite for the checkout flow and wired it into the CI pipeline';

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
  creator = `alex+cv-line-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `CV line counted once ${stamp}`);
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
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior QA Automation Engineer',
        jobType: 'qa_test_automation',
        description: 'Senior QA Automation Engineer, synthetic e2e job for a CV line counted once.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Keeps the checkout suite green.',
        competencies: [competency('End-to-end testing', 60), competency('API testing', 40)],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await approvedRubric(ctx.tx, made.workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const idOf = (name: string) => rubric.competencies.find((c) => c.name === name)?.id ?? '';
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
      // As the mapping stores one cited CV line linked to two competencies: one item per link, the same words.
      await evidence.recordEvidence(ctx, {
        candidateId: lukas,
        source: {
          kind: 'cv',
          label: 'CV',
          url: null,
          blobFileId: null,
          capturedAt: new Date('2026-12-06T08:00:00.000Z'),
          checkedAt: null,
          checkMethod: null,
        },
        items: (
          [
            ['End-to-end testing', 3],
            ['API testing', 2],
          ] as const
        ).map(([name, level]) => ({
          excerpt: LINE,
          excerptSpan: null,
          provenance: 'claim' as const,
          strength: 'supporting' as const,
          limit: 'A claim until a document or a second source supports it.',
          competencies: [{ jobId: job.id, competencyId: idOf(name), level }],
        })),
        synthetic: true,
      });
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
  test(`Scenario: The line widens "up to" for one competency; the other says "counted once" (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: creator });
    await page.goto(`/app/candidates/${lukas}?job=${jobId}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const api = page.getByRole('article', { name: 'API testing' });
    await api.getByRole('button', { name: 'Show the evidence for API testing' }).focus();
    await page.keyboard.press('Enter');
    await expect(api.getByText(LINE)).toBeVisible();
    await expect(api.getByText('Same CV line as End-to-end testing: counted once')).toBeVisible();
    const e2e = page.getByRole('article', { name: 'End-to-end testing' });
    await e2e.getByRole('button', { name: 'Show the evidence for End-to-end testing' }).click();
    await expect(e2e.getByText(LINE)).toBeVisible();
    await expect(e2e.getByText(/counted once/)).toHaveCount(0);
    await expectAccessible(page);
  });
}
