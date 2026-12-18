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
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-193, J2: the profile's "Files read" disclosure, opened by keyboard, axe clean. Its own workspace; the read is
// written as the worker stores it (repository-read.test.ts proves the worker and the choice). Kept in e2e because the
// native <summary> keyboard toggle and axe need a real browser (FilesRead.test.tsx covers the rest).
test.describe.configure({ mode: 'serial' });

const HESSA = 'Hessa Al Mazrouei';
const PATHS = [
  'tests/e2e/flow-3.spec.ts',
  'tests/e2e/flow-7.spec.ts',
  'tests/e2e/flow-1.spec.ts',
  'tests/e2e/flow-9.spec.ts',
];
let creator: string;
let jobId: string;
let personId: string;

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
  creator = `ap+files-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(creator, `Files read ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, createCandidateJobResolver(jobs));
    await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'QA Automation Engineer',
        jobType: 'qa_test_automation',
        description: 'QA Automation Engineer, synthetic e2e job for the files read.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable test suites.',
        competencies: [competency('Test automation design', 60), competency('Defect finding and reporting', 40)],
      });
      await jobs.approveRubric(ctx, saved.id, 'Synthetic: approved for the test.', { revision: saved.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
      const design = rubric?.competencies.find((c) => c.name === 'Test automation design');
      if (!design) throw new Error('The rubric was not approved.');
      ({ personId } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: HESSA,
          identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      }));
      const { sourceId } = await evidence.requestRepositoryRead(ctx, {
        candidateId: personId,
        url: 'https://github.com/hessa-credalent-example/checkout-e2e',
        githubLogin: 'hessa-credalent-example',
        emails: [],
        synthetic: true,
      });
      const selection = {
        commitSha: 'a1b2c3d'.padEnd(40, '0'),
        competencies: [{ competencyId: design.id, read: PATHS, skipped: 5 }],
      };
      await ctx.tx.execute(sql`update evidence.repository_read set status = 'read', total_commits = 12,
        authored_commits = 12, login_matched = true, generated_only_commits = 0, generated_checked = 12,
        commits_truncated = false, code_selection = ${JSON.stringify(selection)}::jsonb where source_id = ${sourceId}`);
    });
  } finally {
    await db.$client.end();
  }
});

test('Scenario: The profile shows "Files read: 4 of 9 eligible, at commit a1b2c3d", opened by keyboard, axe passes', async ({
  page,
}) => {
  await signIn(page, { email: creator });
  await page.goto(`/app/candidates/${personId}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name: HESSA })).toBeVisible({ timeout: 30_000 });
  const files = page.getByRole('region', { name: 'Files read' });
  await expect(files.getByText('checkout-e2e')).toBeVisible();
  const summary = files.getByText('Files read: 4 of 9 eligible, at commit a1b2c3d');
  await expect(files.getByRole('listitem').first()).toBeHidden();
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(files.getByRole('listitem')).toHaveText(PATHS);
  await expectAccessible(page);
});
