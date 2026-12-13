import { assess } from '@credalent/assessment';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createIntake } from '@credalent/intake/composition';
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

// AIV-P1-321: one job with 9 applications, 8 of them assessed. Every application stays at intake stage "new" (nothing
// moves them), as it does after the worker assesses: Desk, Jobs and Candidates must agree that 8 are assessed. The Inbox
// is not covered: it still lists by intake stage (see the PR's follow-up).
// Not covered here: the stage of a person with a completed interview across pages (unit tests in features/ranking and
// features/evidence-profile, which read one `currentInterviewsOf`).
const stamp = Date.now();
const creator = `layla+assessed-${stamp}@example.com`;
const JOB = 'Senior AI Engineer';
const NAMES = [
  'Sara Al Qahtani',
  'Arjun Menon',
  'Priya Nair',
  'Daniel Novak',
  'Hessa Al Mazrouei',
  'Omar Al Suwaidi',
  'Maria Santos',
  'Rana Malik',
  'Youssef Aziz',
];

const competency = (name: string): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent: 100,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

test.beforeAll(async () => {
  const made = await approvedWorkspace(creator, `Demo Hiring Co ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: JOB,
        jobType: 'qa_test_automation',
        description: 'Synthetic e2e job.',
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable systems.',
        competencies: [competency('Systems design')],
      });
      await jobs.approveRubric(ctx, saved.id, 'Synthetic: approved for the test.', { revision: saved.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, made.workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      for (const [i, name] of NAMES.entries()) {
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
        // The last person (Youssef) is not assessed.
        if (i === NAMES.length - 1) continue;
        // AIV-P1-073: what assess() computes from one submitted item at level 4, never a typed score.
        const a = assess(
          { versionId: rubric.id, competencies: rubric.competencies },
          rubric.competencies.map((c) => ({
            itemId: crypto.randomUUID(),
            competencyId: c.id,
            level: 4,
            strength: 'strong',
            provenance: 'submitted',
          })),
        );
        await ctx.tx.execute(sql`insert into assessment.result (id, workspace_id, candidate_id, job_id,
            rubric_version_id, backed_score, upper_bound, meets_need, competency_count, missing_critical, confidence,
            competencies, assessed_at)
          values (${crypto.randomUUID()}, ${made.workspaceId}, ${personId}, ${job.id}, ${rubric.id}, ${a.backedScore},
            ${a.upperBound}, ${a.meetsNeed}, ${a.competencyCount}, ${JSON.stringify(a.missingCritical)}::jsonb,
            ${a.confidence}, ${JSON.stringify(a.competencies)}::jsonb, now())`);
      }
    });
  } finally {
    await db.$client.end();
  }
});

for (const theme of themes)
  test(`Scenario: Assessed count agrees on every page (${theme}, axe)`, async ({ page }) => {
    await page.context().addCookies([{ name: 'theme', value: theme, url: test.info().project.use.baseURL ?? '' }]);
    await signIn(page, { email: creator });
    const main = page.getByRole('main');

    await page.goto('/app');
    await expect(main).toContainText('9 CVs · 8 assessed');

    await page.goto('/app/jobs');
    const row = main.getByRole('article').filter({ hasText: JOB });
    // The card's Evidence stage; the same figure the Desk card names.
    await expect(row).toContainText('8');
    await expectAccessible(page);

    await page.goto('/app/candidates');
    await expect(main).toContainText('Sara Al Qahtani');
    await expect(main).not.toContainText('Youssef Aziz');
  });
