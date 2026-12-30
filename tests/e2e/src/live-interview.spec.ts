import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createIntake, findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { chooseFromMenu, expectAccessible, interviewMore } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-196, a step of J3: the live interview page. A workspace of its own, so the drafts these tests save touch no
// interview another spec reads: a Senior AI Engineer job with an approved scoring guide of two competencies, and Daniel
// Novak's Round 1 (a video round on the built-in plan, AIV-P2-095), started, with its creator as the interviewer.

let creator: string;
let interviewId: string;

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
  creator = `alex+live-interview-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(creator, `Live interview ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const { approvedRubric } = createApprovedRubricReads();
    const interviews = createInterviews(workspaces, jobs, approvedRubric, findApplication);
    await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the live interview page.',
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [competency('Retrieval and evaluation', 60), competency('Cost and reliability', 40)],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      for (const [i, displayName] of ['Daniel Novak'].entries())
        await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
      const [application] = await intake.listApplicationsForJob(ctx, job.id);
      if (!application) throw new Error('Daniel needs an application.');
      ({ interviewId } = await interviews.createInterview(ctx, {
        applicationId: application.applicationId,
        round: 1,
        interviewerUserId: creatorUserId,
        scheduledAt: new Date(),
        competencyIds: rubric.competencies.map((c) => c.id),
      }));
      await interviews.startInterview(ctx, interviewId);
    });
  } finally {
    await db.$client.end();
  }
});

// Every test saves the draft (the buttons save before they navigate): one at a time, so none writes an older copy back.
test.describe.configure({ mode: 'serial' });

const card = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}`) });

test('Scenario: A rating and note on the live page are on the scorecard after "End interview and review"', async ({
  page,
}) => {
  const NOTE = 'Explained how the golden set was built and measured';
  await signIn(page, { email: creator });
  await page.goto(`/app/interviews/${interviewId}`);
  await page.getByRole('button', { name: 'Start video interview' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Live interview' })).toBeVisible();
  await expectAccessible(page);

  await card(page, 'Retrieval and evaluation')
    .getByRole('radiogroup', { name: /^Your assessment/ })
    .getByRole('radio', { name: 'Clearly shown' })
    .check({ force: true });
  await card(page, 'Retrieval and evaluation').getByLabel('What you saw or heard').fill(NOTE);
  await expect(page.getByText('1 of 2 competencies rated')).toBeVisible();

  // Ended at once, inside the autosave delay: the button saves before the scorecard reads the draft.
  await page.getByRole('button', { name: 'End interview and review' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Round 1 scorecard: Daniel Novak' })).toBeVisible();
  // It opens where it says, on Review and submit (AIV-P1-784); the rating is on the guide.
  await expect(page.getByRole('button', { name: 'Submit scorecard' })).toBeVisible();
  await page
    .getByRole('radiogroup', { name: 'Scorecard sections' })
    .getByText(/^Interview guide/)
    .click();
  await expect(card(page, 'Retrieval and evaluation').getByRole('radio', { name: 'Clearly shown' })).toBeChecked();
  await expect(card(page, 'Retrieval and evaluation').getByLabel('What you saw or heard')).toHaveValue(NOTE);
});

// AIV-P1-197: the meeting link, added from the Interviews row by the workspace's creator (an admin), opens the call in
// Teams beside the live page. Refused hosts are MeetingLinkDialog.test.tsx and the module's tests.
test('Scenario: A Teams link added on the Interviews row opens the call from the live page', async ({ page }) => {
  const TEAMS = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';
  await signIn(page, { email: creator });
  await page.goto('/app/interviews?show=list');
  // The meeting link is in the row's "More actions" menu (AIV-P1-694).
  await chooseFromMenu(page, interviewMore(page, 'Daniel Novak'), /^(Add|Change) meeting link for Daniel Novak$/);
  const dialog = page.getByRole('dialog', { name: 'Meeting link' });
  await dialog.getByLabel('Meeting link').fill(TEAMS);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Meeting link saved.')).toBeVisible();

  await page.goto(`/app/interviews/${interviewId}/live`);
  const join = page.getByRole('link', { name: /^Open meeting in Teams/ });
  await expect(join).toHaveAttribute('href', TEAMS);
  await expect(join).toHaveAttribute('target', '_blank');
  await expect(join).toHaveAttribute('rel', 'noopener noreferrer');
});
