import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-114, a step of J3: the recruiter chooses who to interview from the ranking, after a preview, and finds them on
// the Interviews page. This spec has a workspace of its own, so a confirmed choice moves nobody another spec reads: a
// Senior AI Engineer job with an approved scoring guide, Daniel Novak and Priya Nair assessed from real evidence at 55 (their
// gaps: Cost and reliability, not yet backed; Retrieval and evaluation, a claim), and Omar Al Suwaidi and Maria Santos not
// yet scored. The scores follow the scoring formula, not the ticket's illustrative 55 and 49.

let creator: string;
/** Omar's application: he is not assessed, so not in the table (AIV-P1-322); a selection in the URL still holds him. */
let omarApplication = '';

const competency = (name: string, weightPercent: number, levelNeeded: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded,
  type: 'mandatory',
  origin: 'from_description',
});

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+choose-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Choose ${stamp}`);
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
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for choosing who to interview.',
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
      for (const [i, name] of ['Daniel Novak', 'Priya Nair', 'Omar Al Suwaidi', 'Maria Santos'].entries()) {
        const { personId, applicationId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          // AIV-P1-317: Omar sent no CV file, so his row reads "no CV was added" and not "CV received".
          fileIds: name === 'Omar Al Suwaidi' ? [] : [crypto.randomUUID()],
        });
        if (name === 'Omar Al Suwaidi') omarApplication = applicationId;
        if (i > 1) continue;
        for (const [competencyName, level, kind] of [
          ['Python service engineering', 5, 'repository'],
          ['Retrieval and evaluation', 4, 'cv'],
        ] as const)
          await evidence.recordEvidence(ctx, {
            candidateId: personId,
            source: {
              kind,
              label: kind === 'cv' ? 'CV' : 'rag-service',
              url: kind === 'cv' ? null : 'https://code.credalent.example/candidate/rag-service',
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
                competencies: [{ jobId: job.id, competencyId: idOf(competencyName), level }],
              },
            ],
            synthetic: true,
          });
        const snapshot = await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
        if (snapshot.backedScore !== 55)
          throw new Error(`Expected an evidence score of 55, got ${snapshot.backedScore}.`);
      }
    });
  } finally {
    await db.$client.end();
  }
});

async function openRanking(page: Page) {
  await signIn(page, { email: creator });
  await page.goto('/app/jobs');
  const job = page.getByRole('link', { name: 'Senior AI Engineer' });
  await hydrated(job); // a click before React has hydrated the link is lost
  await job.click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  // The rows have streamed in, so focus stays where it is put.
  await expect(table.getByRole('checkbox', { name: /^Select / })).toHaveCount(3);
  return table;
}
const bar = (page: Page) => page.getByRole('region', { name: 'Bulk actions' });
const preview = (page: Page) => page.getByRole('dialog', { name: /^Preview: / });

// SAFETY: mutation check: dropped clearSelection() from useChooseController's onConfirm -> this test failed (2 rows stayed checked)
test('Scenario: Preview, then confirm, by keyboard', async ({ page }) => {
  const table = await openRanking(page);
  await table.getByRole('checkbox', { name: 'Select all 2 shown' }).focus();
  for (const name of ['Daniel Novak', 'Priya Nair']) {
    const box = table.getByRole('checkbox', { name: `Select ${name}` });
    await expect(async () => {
      await page.keyboard.press('Tab');
      await expect(box).toBeFocused({ timeout: 250 });
    }).toPass();
    await page.keyboard.press('Space');
    await expect(box).toBeChecked();
  }
  // A key pressed before the page hydrates is lost (the same page, a heavier table: AIV-P1-551).
  await hydrated(bar(page).getByRole('button', { name: 'Choose for interview' }));
  await bar(page).getByRole('button', { name: 'Choose for interview' }).focus();
  await page.keyboard.press('Enter');

  await expect(preview(page).getByRole('heading')).toHaveText('Preview: 2 people chosen for interview');
  for (const name of ['Daniel Novak', 'Priya Nair']) {
    const person = preview(page).getByRole('listitem').filter({ hasText: name });
    await expect(
      person.getByRole('img', { name: /^55 of 100 backed by evidence · up to \d+ if claims hold$/ }),
    ).toBeVisible();
    await expect(person).toContainText('To investigate: Cost and reliability; Retrieval and evaluation');
  }
  await expect(preview(page)).toContainText('Round 1');
  await expect(preview(page)).not.toContainText('structured screen');
  // AIV-P1-281 Scenario: Choose for interview lists the panel: no fixed "Interviewer: You".
  await expect(preview(page)).not.toContainText('Interviewer: You');
  await expect(preview(page)).toContainText('Add more interviewers when you schedule');
  // The preview is a dialog: focus lands on Cancel, never on Confirm; the reason is prefilled.
  await expect(preview(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(preview(page).getByRole('textbox', { name: 'Reason' })).toHaveValue('First shortlist');
  // Nothing has changed yet.
  // The open dialog hides the page from the accessibility tree: look behind it.
  await expect(
    page
      .getByRole('table', { name: 'Ranked candidates', includeHidden: true })
      .getByRole('row', { includeHidden: true })
      .filter({ hasText: 'Daniel Novak' }),
  ).not.toContainText(/Chosen for interview|Round 1/);

  await page.keyboard.press('Shift+Tab');
  await expect(preview(page).getByRole('button', { name: 'Choose 2 for interview' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText('2 people chosen for interview. They are on the Interviews page, not scheduled yet.'),
  ).toBeVisible({ timeout: 20_000 }); // the action's first call compiles it in the dev server
  for (const name of ['Daniel Novak', 'Priya Nair']) {
    const row = table.getByRole('row').filter({ hasText: name });
    // AIV-P2-007, AIV-P1-685: the row shows their stage, and where to schedule their round is first in its menu.
    // The refreshed ranking can land after the default 5 s on a slow runner (the confirm's response re-renders the page).
    await expect(row).toContainText(/Chosen for interview|Round 1/, { timeout: 20_000 });
    await row.getByRole('button', { name: `More actions for ${name}` }).click();
    await expect(page.getByRole('menuitem').first()).toHaveAttribute('href', '/app/interviews');
    await expect(page.getByRole('menuitem', { name: `Schedule Round 1, ${name}` })).toBeVisible();
    await page.keyboard.press('Escape');
  }
  // AIV-P1-149: the rows above came back in the confirm's own response (revalidatePath), and the selection is
  // cleared for good, so a new bulk action never starts from the people just chosen (AGENTS.md 1.5).
  await expect(table.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  await expect(page).toHaveURL((url) => !url.searchParams.has('selected'));
  // Everyone else stays on the page, unchanged: not assessed yet, named under the table (AIV-P1-322).
  for (const name of ['Omar Al Suwaidi', 'Maria Santos'])
    await expect(
      page.getByRole('list', { name: 'Not assessed yet' }).getByRole('listitem').filter({ hasText: name }),
    ).not.toContainText(/Chosen for interview|Round 1/);

  await page.goto('/app/interviews?show=list');
  const interviews = page.getByRole('table', { name: 'Interviews' });
  for (const name of ['Daniel Novak', 'Priya Nair']) {
    const row = interviews.getByRole('row').filter({ hasText: name });
    await expect(row).toContainText('Round 1');
    await expect(row).not.toContainText('structured screen');
    await expect(row).toContainText('Not scheduled yet');
  }
  await expect(interviews.getByRole('row').filter({ hasText: 'Omar Al Suwaidi' })).toHaveCount(0);

  // AIV-P2-007: schedule Daniel's Round 1 from the Interviews page. Nobody is contacted.
  const daniel = interviews.getByRole('row').filter({ hasText: 'Daniel Novak' });
  await expect(() => daniel.getByRole('button', { name: 'Schedule Daniel Novak' }).click({ timeout: 1000 })).toPass();
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await expect(dialog).toContainText('The interviewer gets the scorecard link and a calendar file.');
  await expectAccessible(page);
  // Scenario: Validation. No time yet: nothing is created.
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Choose a future time');
  const nextWeek = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  await dialog.getByLabel('Date').fill(nextWeek);
  await dialog.getByLabel('Time (Gulf time)').fill('11:00');
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  // AIV-P2-090: the invitation preview follows a saved time; Not now sends the candidate nothing.
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('Scheduled. The interviewer has the scorecard link and a calendar file.')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(daniel).toContainText('Scheduled');
  await expect(daniel).toContainText('11:00');

  // Scenario: Interviewer clash. Priya at Daniel's time with the same interviewer warns, with a warning.
  const priya = interviews.getByRole('row').filter({ hasText: 'Priya Nair' });
  await expect(() => priya.getByRole('button', { name: 'Schedule Priya Nair' }).click({ timeout: 1000 })).toPass();
  const clash = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await clash.getByLabel('Date').fill(nextWeek);
  await clash.getByLabel('Time (Gulf time)').fill('11:30');
  await clash.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(clash.getByRole('alert')).toContainText('already has an interview at this time');
  await expect(clash.getByRole('button', { name: 'Keep this time' })).toBeVisible();
  await clash.getByRole('button', { name: 'Cancel' }).click();
  await expect(priya).toContainText('Not scheduled yet');
});

test('Scenario: The choose preview for a person not assessed yet needs a reason, and Cancel changes nothing', async ({
  page,
}) => {
  const table = await openRanking(page);
  // Omar is not assessed, so not in the table (AIV-P1-322): My desk's "Invite all" link (`?invite=`) still opens the
  // preview for him, which is the preview's not-scored branch.
  await page.goto(`${new URL(page.url()).pathname}?invite=${omarApplication}`);
  await expect(preview(page)).toContainText('Omar Al SuwaidiNot started: no CV was added');
  await expect(preview(page)).not.toContainText('No evidence gap');
  // The reason starts filled; a clear made before the page hydrates is lost, so it is repeated until the message shows.
  await expect(async () => {
    await preview(page).getByRole('textbox', { name: 'Reason' }).fill('');
    await expect(preview(page)).toContainText('Give a reason for this choice', { timeout: 1000 });
  }).toPass();
  await expect(preview(page).getByRole('button', { name: 'Choose 1 for interview' })).toBeDisabled();
  await preview(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(preview(page)).toHaveCount(0);
  await expect(table).not.toContainText('Omar Al Suwaidi');
  await expect(page.getByRole('list', { name: 'Not assessed yet' })).not.toContainText('Chosen for interview');
});
