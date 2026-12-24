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
import type { Page } from '@playwright/test';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { scoreText, seededScore } from './demo.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-004 and AIV-P1-487, a step of J3: the interview scorecard. In AP's workspace "Demo" (seed.ts) Daniel Novak's
// Round 1 on Senior AI Engineer is in progress with AP as its interviewer, and tests "Retrieval and evaluation" (a CV
// claim) and "Cost and reliability" (an incident review he submitted), each with two stored suggested questions. The
// page calls no model. The early submission has a workspace of its own: one assessed Daniel Novak, booked three days
// ahead. What the page shows, who may edit it and the preview before submit are ScorecardClient.test.tsx and the
// interviews module's tests.
const AP = 'ap@example.com';
const NOTE = 'Walked through the 200-question set he built';
/** Daniel's score as seed.ts stored it, assessed 14 Nov, in the one notation (AIV-P1-073: read, never typed). */
const score = async () => scoreText(await seededScore('Daniel Novak')).caption;
let creator: string;
let interviewId: string;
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

/** Opens Daniel's scorecard from the Interviews list. */
async function openScorecard(page: Page) {
  await page.goto('/app/interviews?show=list');
  await page.getByRole('row').filter({ hasText: 'Daniel Novak' }).getByRole('link', { name: 'Open scorecard' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Round 1 scorecard: Daniel Novak' })).toBeVisible();
}

// AIV-P1-714: one competency is drawn at a time, chosen from the list; the tabs hold the guide, the notes and the review.
const choose = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Competencies' })
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
const openTab = (page: Page, name: string) =>
  page
    .getByRole('radiogroup', { name: 'Scorecard sections' })
    .getByText(new RegExp(`^${name}`))
    .click();
const card = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}`) });
// The competency's name is a visually hidden span in the legend, which the browser's accessible name sets off with a space.
const rating = (page: Page, name: string) =>
  page.getByRole('radiogroup', { name: new RegExp(`^Your assessment ?: ${name}$`) });
// Playwright does not read a disabled fieldset with role="radiogroup" as disabled, so the state is checked on a radio.
const ratingRadio = (page: Page, name: string) => rating(page, name).getByRole('radio', { name: 'Not shown' });
// A question's marks are one radio group (AIV-P1-694); "Clear mark" beside it is the way back to no mark.
const question = (page: Page, number: number) =>
  card(page, 'Cost and reliability').getByRole('radiogroup', { name: `Question ${number}` });
const notAsked = (page: Page, number: number) => question(page, number).getByRole('radio', { name: 'Not asked' });

/** Marks a question "Not asked", or clears it, by keyboard: a retry, or a local database an earlier run left, may hold it already. */
async function setNotAsked(page: Page, number: number, on: boolean) {
  const radio = notAsked(page, number);
  if ((await radio.isChecked()) === on) return;
  if (on) {
    await radio.focus();
    await page.keyboard.press('Space');
  } else {
    await card(page, 'Cost and reliability')
      .getByRole('listitem')
      .filter({ has: page.getByRole('radiogroup', { name: `Question ${number}` }) })
      .getByRole('button', { name: 'Clear mark' })
      .focus();
    await page.keyboard.press('Enter');
  }
  await expect(radio).toBeChecked({ checked: on });
}

test('Scenario: Rate and note, and a competency that was not tested stays a gap: by keyboard, saved, and kept on reopening', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await openScorecard(page);

  // Rate "Retrieval and evaluation" (the radios are drawn hidden, so from the keyboard).
  const retrieval = rating(page, 'Retrieval and evaluation');
  await retrieval.getByRole('radio', { name: 'Not shown' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const clearly = retrieval.getByRole('radio', { name: 'Clearly shown' });
  await expect(clearly).toBeChecked();
  await card(page, 'Retrieval and evaluation').getByLabel('What you saw or heard').fill(NOTE);

  // Mark both questions of "Cost and reliability" as not asked. An earlier run (a retry, or a local database) saved both
  // marks in "Demo": open the second again first, so the first mark alone leaves the rating enabled.
  await choose(page, 'Cost and reliability');
  await setNotAsked(page, 2, false);
  await setNotAsked(page, 1, true);
  await expect(ratingRadio(page, 'Cost and reliability')).toBeEnabled();
  await setNotAsked(page, 2, true);
  await expect(ratingRadio(page, 'Cost and reliability')).toBeDisabled();
  await expect(card(page, 'Cost and reliability').getByText('Not assessed in this round · stays a gap')).toBeVisible();

  // A recommendation is not a decision.
  await openTab(page, 'Review and submit');
  await page.getByRole('radio', { name: 'Recommend for the Round 2 shortlist' }).check();

  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save and close' }).click();
  // AIV-P1-710: opened from the list, it returns to that list view.
  await expect(page).toHaveURL(/\/app\/interviews\?show=list$/);
  // Nothing moved: his interview is still in progress and still listed.
  await page.goto('/app/interviews?show=list');
  await expect(page.getByRole('row').filter({ hasText: 'Daniel Novak' }).getByRole('cell').nth(5)).toHaveText(
    'In progress',
  );

  await openScorecard(page);
  await expect(rating(page, 'Retrieval and evaluation').getByRole('radio', { name: 'Clearly shown' })).toBeChecked();
  await expect(card(page, 'Retrieval and evaluation').getByLabel('What you saw or heard')).toHaveValue(NOTE);
  await choose(page, 'Cost and reliability');
  await expect(notAsked(page, 1)).toBeChecked();
  await expect(notAsked(page, 2)).toBeChecked();
  await expect(ratingRadio(page, 'Cost and reliability')).toBeDisabled();
  await expect(card(page, 'Cost and reliability').getByText('Not assessed in this round · stays a gap')).toBeVisible();
  await openTab(page, 'Review and submit');
  await expect(page.getByRole('radio', { name: 'Recommend for the Round 2 shortlist' })).toBeChecked();
  // Daniel's evidence score is still the stored one, here and on the ranking; his stage is as it was.
  await expect(page.getByRole('img', { name: await score() }).first()).toBeVisible();
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  const ranked = page
    .getByRole('table', { name: 'Ranked candidates' })
    .getByRole('row')
    .filter({ hasText: 'Daniel Novak' });
  // AIV-P2-007: the line under his name is his round, still under way: the scorecard draft changed nothing.
  await expect(ranked).toContainText('Round 1 in progress');
  const daniel = await seededScore('Daniel Novak');
  await expect(ranked).toContainText(scoreText(daniel).cell);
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

  // The scorecard's source line carries the Gulf day, as the audit trail does.
  await page.goto(`/app/interviews/${interviewId}`);
  // The source line is in the evidence fold of a competency that cites it: open the fold, then read it.
  await page.getByRole('button', { name: 'View supporting evidence' }).click();
  await expect(page.getByText(`Interviewer's scorecard, ${gulfDay()}`).first()).toBeVisible();
});
