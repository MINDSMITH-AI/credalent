import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake, findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-487: an interview started before its scheduled time. Submitting its scorecard asks first ("Submit now" or "Not
// yet"); once submitted the Interviews calendar says "Scorecard submitted before the scheduled time" rather than
// "Completed", and the scorecard's source line carries the Gulf day. A workspace of its own: one assessed Daniel Novak.
let creator: string;
let interviewId: string;
const NOTE = 'Walked through the 200-question set he built';
const competency = (name: string, weightPercent: number, levelNeeded: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded,
  type: 'mandatory',
  origin: 'from_description',
});
/** "13 Dec": the day in the Gulf, which is what the source line says (AGENTS.md 3.9). */
const gulfDay = () =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' }).format(new Date());

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+early-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Early ${stamp}`);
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
    const interviews = createInterviews(workspaces, jobs, approvedRubric, findApplication);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the early scorecard.',
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [
          competency('Python service engineering', 55, 4),
          competency('Retrieval and evaluation', 20, 3),
          competency('Cost and reliability', 25, 3),
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await approvedRubric(ctx.tx, made.workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const idOf = (name: string) => rubric.competencies.find((c) => c.name === name)?.id ?? '';
      const { personId, applicationId } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: 'Daniel Novak',
          identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
      for (const [name, level, kind] of [
        ['Python service engineering', 5, 'repository'],
        ['Retrieval and evaluation', 4, 'cv'],
      ] as const)
        await evidence.recordEvidence(ctx, {
          candidateId: personId,
          source: {
            kind,
            label: kind === 'cv' ? 'CV' : 'rag-service',
            url: kind === 'cv' ? null : 'https://code.credalent.example/daniel/rag-service',
            blobFileId: null,
            capturedAt: new Date('2026-11-10T08:00:00.000Z'),
            checkedAt: kind === 'cv' ? null : new Date('2026-11-12T08:00:00.000Z'),
            checkMethod: kind === 'cv' ? null : 'Commit history',
          },
          items: [
            {
              excerpt: kind === 'cv' ? 'raised answer accuracy from 71% to 88%' : 'authored 301 of 340 commits',
              excerptSpan: null,
              provenance: kind === 'cv' ? 'claim' : 'corroborated',
              strength: kind === 'cv' ? 'supporting' : 'strong',
              limit: kind === 'cv' ? 'A claim until a second source supports it.' : 'Shows the code, not its use.',
              competencies: [{ jobId: job.id, competencyId: idOf(name), level }],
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
      interviewId = (
        await interviews.createInterview(ctx, {
          applicationId,
          round: 1,
          interviewerUserId: made.creatorUserId,
          competencyIds: [idOf('Retrieval and evaluation'), idOf('Cost and reliability')],
        })
      ).interviewId;
      // Booked three days ahead, then started now: the interview has not happened yet.
      await interviews.scheduleInterview(ctx, {
        interviewId,
        scheduledAt: new Date(Date.now() + 3 * 86_400_000),
        interviewerUserId: made.creatorUserId,
      });
      await interviews.startInterview(ctx, interviewId);
    });
  } finally {
    await db.$client.end();
  }
});

test('Scenario: Submitting before the interview asks first; the calendar and the source line say so', async ({
  page,
}) => {
  await signIn(page, { email: creator });
  await page.goto(`/app/interviews/${interviewId}`);
  const submit = page.getByRole('button', { name: 'Submit scorecard' });
  const ratings = page.getByRole('radiogroup', { name: /^Your assessment ?: Retrieval and evaluation$/ });
  await ratings.getByRole('radio', { name: 'Clearly shown' }).focus();
  await page.keyboard.press('Space');
  await page
    .getByRole('region', { name: /^Retrieval and evaluation/ })
    .getByLabel('What you saw or heard')
    .fill(NOTE);
  // AIV-P1-716: submitting is its own stage, after the ratings are in.
  await page
    .getByRole('radiogroup', { name: 'Scorecard sections' })
    .getByText(/^Review and submit/)
    .click();
  await expect(page.getByText('From 55 to 75 of 100 backed by evidence.')).toBeVisible();
  const early = page
    .getByRole('alert')
    .filter({ hasText: /This interview is scheduled for .*Submit the scorecard now\?/ });
  // A click before the page hydrates is lost, so it is repeated until the form answers.
  await expect(async () => {
    await submit.focus();
    await page.keyboard.press('Enter');
    await expect(early).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(early).toContainText('Gulf time');
  await expectAccessibleInBothThemes(page);
  await early.getByRole('button', { name: 'Not yet' }).click();
  await expect(early).toHaveCount(0);
  await expect(page.getByText('This scorecard is submitted. It can no longer change.')).toHaveCount(0);
  await submit.focus();
  await page.keyboard.press('Enter');
  await early.getByRole('button', { name: 'Submit now' }).click();
  await page
    .getByRole('alert')
    .filter({ hasText: '1 of 2 competencies is not rated' })
    .getByRole('button', { name: 'Submit anyway' })
    .click();
  await page.getByRole('button', { name: 'Confirm and submit' }).click();
  await expect(page.getByText('This scorecard is submitted. It can no longer change.')).toBeVisible();

  // The calendar does not call it Completed: its time has not come.
  await page.goto('/app/interviews?show=list');
  const row = page.getByRole('row').filter({ hasText: 'Daniel Novak' });
  await expect(row).toContainText('Scorecard submitted before the scheduled time');
  await expect(row).not.toContainText('Completed');
  await expectAccessibleInBothThemes(page);

  // The scorecard's source line carries the Gulf day, as the audit trail does.
  await page.goto(`/app/interviews/${interviewId}`);
  // The source line is in the evidence fold of a competency that cites it: open the fold, then read it.
  await page.getByRole('button', { name: 'View supporting evidence' }).click();
  await expect(page.getByText(`Interviewer's scorecard, ${gulfDay()}`).first()).toBeVisible();
});
