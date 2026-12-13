import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import type { RecordEvidenceInput } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Locator, Page } from '@playwright/test';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes, expectKeyboardPath, setTheme } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P2-071, the J2 step "Calibrate" (docs/01-design/journeys.md), in a workspace of its own so the shared Demo's rows
// stay as the other specs expect them. Substitution: the demo seed assesses four people on Senior AI Engineer, not the
// artboard's nineteen, so this workspace assesses eight (synthetic cast) on a job of the same name and the six are the
// selection rule's pick from them (ranks 1 to 4 and two below, modules/assessment domain/calibration.ts).

const PEOPLE = [
  'Sara Al Qahtani',
  'Arjun Menon',
  'Huda Al Mansoori',
  'Daniel Novak',
  'Omar Al Suwaidi',
  'Priya Nair',
  'Maria Santos',
  'Rana Malik',
] as const;
const REASON = 'Product judgement the CV undersells.';
const LOWER = 'Little backed evidence for the weight it carries.';
const RETRY = 'A reference confirms the launch.';

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

type Provenance = 'claim' | 'corroborated' | 'submitted';
const KIND = { claim: 'cv', corroborated: 'repository', submitted: 'portal_submission' } as const;
const STRENGTH = { claim: 'supporting', corroborated: 'strong', submitted: 'medium' } as const;

const evidenceOf = (jobId: string, candidateId: string, competencyId: string, p: Provenance): RecordEvidenceInput => ({
  candidateId,
  source: {
    kind: KIND[p],
    label: p === 'claim' ? 'CV' : 'rag-service',
    url: p === 'claim' ? null : 'https://code.credalent.example/candidate/rag-service',
    blobFileId: null,
    capturedAt: new Date('2026-11-10T08:00:00.000Z'),
    checkedAt: p === 'claim' ? null : new Date('2026-11-12T08:00:00.000Z'),
    checkMethod: p === 'claim' ? null : 'Commit history',
  },
  items: [
    {
      excerpt: p === 'corroborated' ? 'authored 301 of 340 commits' : 'cut inference cost by 40%',
      excerptSpan: p === 'claim' ? 'page 1' : null,
      provenance: p,
      strength: STRENGTH[p],
      limit: 'Synthetic limit statement.',
      competencies: [{ jobId, competencyId, level: 4 }],
    },
  ],
  synthetic: true,
});

/** A job with an approved rubric and `people` assessed: the first third on corroborated work, the next on a submission, the rest on claims. */
async function jobWith(
  creatorUserId: string,
  workspaceId: string,
  title: string,
  people: readonly string[],
  stamp: number,
  hiringOwnerUserId: string | null = null,
) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    return await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title,
        jobType: 'ai_llm_engineering',
        hiringOwnerUserId,
        description: `${title}, synthetic e2e job for the Calibrate page.`,
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [competency('Python service engineering', 60), competency('Product judgement', 40)],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const idOf = (name: string) => rubric.competencies.find((c) => c.name === name)?.id ?? '';
      for (const [i, name] of people.entries()) {
        const { personId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${title.length}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        const provenance: Provenance = i < 3 ? 'corroborated' : i < 6 ? 'submitted' : 'claim';
        await evidence.recordEvidence(
          ctx,
          evidenceOf(job.id, personId, idOf('Python service engineering'), provenance),
        );
        await evidence.recordEvidence(ctx, evidenceOf(job.id, personId, idOf('Product judgement'), 'claim'));
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
      }
      return job.id;
    });
  } finally {
    await db.$client.end();
  }
}

/**
 * A second recruiter in the workspace (AIV-P1-513), invited and accepted, who agrees with all six: their views make
 * every card double-scored, so "Scorers agree" and "Where scorers differ" have something to show.
 */
async function secondScorerAgrees(workspaceId: string, creatorUserId: string, jobId: string, email: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, createCandidateJobResolver(jobs));
    const userId = await syntheticUser(db, email);
    const { token } = await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) =>
      workspaces.inviteMember(ctx, { email, role: 'recruiter', title: null, jobIds: [], clientIds: [] }),
    );
    await workspaces.acceptInvitation({ userId, email }, token);
    await workspaces.withWorkspace({ userId }, workspaceId, async (ctx) => {
      const summary = await assessment.startCalibration(ctx, jobId);
      if (summary.status !== 'started') throw new Error('Calibration has not started.');
      for (const candidateId of summary.candidateIds)
        await assessment.recordView(ctx, { calibrationId: summary.calibrationId, candidateId, view: 'agree' });
    });
  } finally {
    await db.$client.end();
  }
}

const cards = (page: Page) =>
  page
    .getByRole('list')
    .filter({ has: page.getByRole('radiogroup') })
    .getByRole('listitem');
const view = (card: Locator, name: string) => card.getByRole('radio', { name, exact: true });
/** The icon button a person presses: the radio's label, as its input is visually hidden. */
const press = (card: Locator, name: string) => view(card, name).locator('xpath=..').click();
const stageLine = (page: Page) =>
  page.getByRole('navigation', { name: 'Stages of this job' }).getByRole('link', { name: /Calibrate/ });
const ranking = (page: Page) => page.getByRole('table', { name: 'Ranked candidates' });

test('J2 Calibrate: six cards, a reason for a disagreement, optional, nothing in the ranking changes', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const stamp = Date.now();
  const creator = `ap+calibrate-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(creator, 'J2 workspace');
  const jobId = await jobWith(creatorUserId, workspaceId, 'Senior AI Engineer', PEOPLE, stamp);
  const smallJob = await jobWith(creatorUserId, workspaceId, 'Data Analyst', PEOPLE.slice(0, 3), stamp);

  // "No URL holds a reason or a name" (#512): every request the page makes.
  const urls: string[] = [];
  page.on('request', (request) => urls.push(decodeURIComponent(request.url())));

  await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(ranking(page)).toBeVisible({ timeout: 30_000 });
  // The table first draws as its loading shape (aria-busy), not the rows: snapshot the rows.
  await expect(ranking(page)).not.toHaveAttribute('aria-busy', 'true', { timeout: 30_000 });
  const rankingBefore = await ranking(page).innerText();

  // Scenario: Calibration is optional.
  await page.goto(`/app/jobs/${jobId}/calibrate`);
  await expect(page).toHaveTitle('Calibrate · Senior AI Engineer · Credalent', { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 2, name: 'Calibrate', exact: true })).toBeVisible();
  await expect(stageLine(page)).toHaveAccessibleName('5. Calibrate Optional');
  const skip = page.getByRole('link', { name: 'Skip to Interviews' });
  await expect(skip).toHaveAttribute('href', `/app/jobs/${jobId}/interviews`);
  // AIV-P2-142: the page's one primary button, with its words (its flow is the test below).
  await expect(page.getByRole('button', { name: 'Calibrate with AI' })).toBeVisible();
  // AIV-P1-513: the Credalent Blue head and Kpis. Nobody has double-scored yet: no figure, and an Empty state.
  await expect(page.getByRole('link', { name: 'Open the scoring guide' })).toHaveAttribute(
    'href',
    `/app/jobs/${jobId}/rubric`,
  );
  await expect(page.getByText('Scorers agree', { exact: true }).locator('xpath=..')).toContainText('Not yet available');
  await expect(page.getByRole('heading', { name: 'Nobody has double-scored yet' })).toBeVisible();

  // Scenario: the page for Senior AI Engineer: six cards in rank order.
  const six = cards(page);
  await expect(six).toHaveCount(6);
  const ranks = (await six.allInnerTexts()).map((text) => Number(/^#(\d+)/.exec(text)?.[1]));
  expect(ranks).toEqual(ranks.toSorted((a, b) => a - b));
  expect(ranks[0]).toBe(1);
  await expect(six.first()).toContainText(/\d+ of 100 backed by evidence/);

  // Scenario: Every view control shows an icon and Icon buttons say what they do.
  const first = six.first();
  const higher = view(first, 'Should be higher');
  // Before hydration a click is lost: nothing is pressed until the radios are React's.
  await hydrated(higher);
  for (const radio of [view(first, 'Agree'), higher, view(first, 'Should be lower')]) {
    const box = await radio.locator('xpath=..').boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(40);
    expect(box?.height).toBeGreaterThanOrEqual(40);
    await expect(radio.locator('xpath=..').locator('svg[aria-hidden="true"]')).toHaveCount(1);
  }
  await higher.locator('xpath=..').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Should be higher');
  await page.mouse.move(0, 0, { steps: 10 });
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(async () => {
    await higher.blur();
    await higher.focus();
    await expect(page.getByRole('tooltip')).toHaveText('Should be higher', { timeout: 1000 });
  }).toPass();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);

  // Choosing it by keyboard: the card says so in words and the reason field takes focus.
  await higher.focus();
  await page.keyboard.press('Space');
  await expect(first.getByText('Your view: Should be higher')).toBeVisible();
  const name = ((await first.getByRole('radiogroup').locator('legend').textContent()) ?? '').replace(
    'Your view of ',
    '',
  );
  const reasonField = first.getByLabel(`Why should ${name} rank higher? (required)`);
  await expect(reasonField).toBeFocused();
  // The field arrives clean: the error is for leaving it empty, not for arriving.
  await expect(reasonField).not.toHaveAttribute('aria-invalid', 'true');

  // Leaving with no reason: the error names what is needed, linked to its field; nothing is saved.
  await page.keyboard.press('Tab');
  const needed = page.locator(`[id="${(await reasonField.getAttribute('aria-describedby')) ?? 'none'}"]`);
  await expect(needed).toHaveText(`Why should ${name} rank higher? (required)`);
  await expect(needed).toBeVisible();
  await expect(reasonField).toHaveAttribute('aria-invalid', 'true');
  expect(await reasonField.getAttribute('aria-describedby')).toBe(await needed.getAttribute('id'));
  await expect(stageLine(page)).toHaveAccessibleName('5. Calibrate Optional');
  await expectAccessibleInBothThemes(page);

  // Scenario: Say why I disagree: the reason saves when I leave the card, and "Agreement so far" and the header follow.
  await reasonField.fill(REASON);
  await reasonField.blur();
  await expect(first.getByText('Saved', { exact: true })).toBeVisible();
  await expect(stageLine(page)).toHaveAccessibleName('5. Calibrate 0 of 6 agreed');
  await expect(page.getByRole('region', { name: 'Agreement so far' })).toContainText('0 of 6');

  // Record the other five: four agree, one "lower" with its reason. Six views in all.
  for (const i of [1, 2, 3, 4]) {
    await press(six.nth(i), 'Agree');
    await expect(six.nth(i).getByText('Saved', { exact: true })).toBeVisible();
  }
  const last = six.nth(5);
  await press(last, 'Should be lower');
  const lastField = last.getByLabel(/^Why should .* rank lower\? \(required\)$/);
  await expect(lastField).toBeFocused();
  await lastField.fill(LOWER);
  await lastField.blur();
  await expect(last.getByText('Saved', { exact: true })).toBeVisible();
  const summary = page.getByRole('region', { name: 'Agreement so far' });
  await expect(summary).toContainText('4 of 6');
  await expect(summary).toContainText('agreed by');
  await expect(stageLine(page)).toHaveAccessibleName('5. Calibrate 4 of 6 agreed');

  // The saved views come back after a reload, in the cards.
  await page.reload();
  await expect(view(cards(page).first(), 'Should be higher')).toBeChecked();
  await expect(
    cards(page)
      .first()
      .getByLabel(/^Why should .* rank higher\?/),
  ).toHaveValue(REASON);

  // Scenario: Calibrate shows agreement with its basis (AIV-P1-513). A second recruiter agrees with all six: the first
  // card (higher) and the last (lower) differ, the other four agree, so 4 of 6 double-scored agree.
  await secondScorerAgrees(workspaceId, creatorUserId, jobId, `hassan+calibrate-${stamp}@example.com`);
  await page.reload();
  const kpi = (label: string) => page.getByText(label, { exact: true }).locator('xpath=..');
  await expect(kpi('Scorers agree')).toContainText('67%Observed');
  await expect(kpi('Scorers agree')).toContainText('On 6 double-scored candidates');
  await expect(kpi('Biggest gap')).toContainText('Should be higher · Agree');
  await expect(kpi('Scoring guide version')).toContainText('1Observed');
  const differ = page.getByRole('table', { name: 'Where scorers differ' });
  await expect(differ.getByRole('columnheader')).toHaveText([
    'Candidate',
    'You',
    `hassan+calibrate-${stamp}`,
    'Credalent',
    'Agreement',
  ]);
  const rows = differ.getByRole('row');
  await expect(rows.nth(1)).toContainText('Should be higherAgree');
  await expect(rows.nth(1).getByRole('cell').last()).toHaveText('Discuss');
  await expect(rows.nth(2).getByRole('cell').last()).toHaveText('Agree');
  await expect(rows.nth(6).getByRole('cell').last()).toHaveText('Discuss');

  // Scenario: Nothing changes in the ranking: the same order and scores as before.
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(ranking(page)).toBeVisible();
  // The table first draws as its loading shape, then the rows.
  await expect.poll(() => ranking(page).innerText()).toBe(rankingBefore);

  // Scenario: Save fails: the choice and the reason stay, with the message, and Try again saves.
  await page.goto(`/app/jobs/${jobId}/calibrate`);
  const again = cards(page).nth(1);
  await expect(view(again, 'Agree')).toBeChecked();
  await hydrated(view(again, 'Agree'));
  await page.route('**/calibrate', (route) =>
    route.request().headers()['next-action'] ? route.abort() : route.continue(),
  );
  await press(again, 'Should be higher');
  const againField = again.getByLabel(/^Why should .* rank higher\? \(required\)$/);
  await againField.fill(RETRY);
  await againField.blur();
  await expect(again.getByRole('alert')).toHaveText('Your view was not saved. Try again.');
  await expect(view(again, 'Should be higher')).toBeChecked();
  await expect(againField).toHaveValue(RETRY);
  await page.unroute('**/calibrate');
  await again.getByRole('button', { name: 'Try again' }).click();
  await expect(again.getByText('Saved', { exact: true })).toBeVisible();
  await expect(again.getByRole('alert')).toHaveCount(0);

  // Axe in both themes, the keyboard path, and the page against the artboard (Linux baselines only).
  await expectKeyboardPath(page);
  // The suggestion settles before the screenshots: the fake model answers these reasons with nothing that holds.
  await expect(page.getByRole('region', { name: 'Suggested scoring guide change' })).toContainText(
    'No scoring guide change suggested.',
    { timeout: 30_000 },
  );
  for (const theme of themes.toReversed()) {
    await setTheme(page, theme);
    await expectAccessible(page);
    await expect(page).toHaveScreenshot(`calibrate-${theme}.png`, {
      fullPage: true,
      // The member's name carries this run's timestamp; the workspace name is fixed, so the header's width is too.
      mask: [
        page.locator('nextjs-portal'),
        page.getByText(/agreed by ap\+calibrate/),
        page.getByText(/hassan\+calibrate/),
      ],
    });
  }

  // No URL carries a reason or a name (#512: reasons stay in the database).
  for (const url of urls) {
    for (const reason of [REASON, LOWER, RETRY]) expect(url).not.toContain(reason.slice(0, 20));
    for (const person of PEOPLE) expect(url).not.toContain(person);
  }

  // Scenario: Fewer than six assessed: three cards and the note.
  await page.goto(`/app/jobs/${smallJob}/calibrate`);
  await expect(cards(page)).toHaveCount(3);
  await expect(page.getByText('Calibration works best with at least six assessed candidates.')).toBeVisible();
  await expectAccessibleInBothThemes(page);

  // Scenario: Calibration is optional: "Skip to Interviews" opens Interviews.
  await page.getByRole('link', { name: 'Skip to Interviews' }).click();
  await expect(page).toHaveURL(`/app/jobs/${smallJob}/interviews`, { timeout: 30_000 });
});

// AIV-P2-142, "Calibrate with AI", on the fake model (tests/e2e/ai-fixtures.json answers by rank: rank 3 "higher" on a
// claim, rank 7 citing a source it was not given, the others "agree"). A workspace of its own, so the first test's
// views are not in its counts.
test('J2 Calibrate with AI: discard stores nothing; drafts to confirm, one blank, one edited; whole failure', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const stamp = Date.now();
  const creator = `ap+calibrate-ai-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(creator, `Calibrate AI ${stamp}`);
  const jobId = await jobWith(creatorUserId, workspaceId, 'Senior AI Engineer', PEOPLE, stamp);
  const smallJob = await jobWith(creatorUserId, workspaceId, 'Data Analyst', PEOPLE.slice(0, 3), stamp);
  const urls: string[] = [];
  page.on('request', (request) => urls.push(decodeURIComponent(request.url())));

  await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(ranking(page)).toBeVisible({ timeout: 30_000 });
  // The table first draws as its loading shape (aria-busy), not the rows: snapshot the rows.
  await expect(ranking(page)).not.toHaveAttribute('aria-busy', 'true', { timeout: 30_000 });
  const rankingBefore = await ranking(page).innerText();
  await page.goto(`/app/jobs/${jobId}/calibrate`);
  await expect(page.getByText(/Check six candidates/)).toBeVisible({ timeout: 30_000 });
  const ai = page.getByRole('button', { name: 'Calibrate with AI' });
  await hydrated(ai);
  await expect(ai.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  const preview = page.getByRole('region', { name: 'Views drafted by AI' });

  // Scenario: Discard stores nothing. By keyboard: focus moves into the drafts, and Escape brings it back to the button.
  await ai.focus();
  await page.keyboard.press('Enter');
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview.locator('ol').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect(ai).toBeFocused();
  await ai.click();
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await preview.getByRole('button', { name: 'Discard' }).click();
  await expect(preview).toHaveCount(0);
  await expect(cards(page)).toHaveCount(6);
  await expect(page.getByRole('link', { name: 'Skip to Interviews' })).toBeVisible();
  await expect(stageLine(page)).toHaveAccessibleName('5. Calibrate Optional');

  // Scenario: Draft and confirm all: each card prefilled, its view in words and its cited sources; nothing stored yet.
  await ai.click();
  await expect(preview).toBeVisible({ timeout: 30_000 });
  const drafts = preview.locator('ol > li');
  await expect(drafts).toHaveCount(6);
  await expect(preview.getByText(/^Drafted by AI: /)).toHaveCount(5);
  const third = drafts.nth(2);
  await expect(third).toContainText('Drafted by AI: Should be higher');
  await expect(third).toContainText('The cost cut is a claim a request could back.');
  await expect(third.locator('mark')).toContainText('cut inference cost by 40%');
  await expect(page.getByRole('button', { name: 'Calibrate with AI' })).toHaveCount(0);
  await expect(stageLine(page)).toHaveAccessibleName('5. Calibrate Optional');

  // Scenario: A rejected citation blanks only that card.
  const blank = drafts.nth(4);
  await expect(blank).toContainText('#7');
  await expect(blank).toContainText('No draft for this candidate');

  // Scenario: Icon controls say what they do: a tooltip on hover and on focus, the same words as its name.
  const top = drafts.first();
  const edit = top.getByRole('button', { name: /^Edit your view of / });
  const editName = (await edit.getAttribute('aria-label')) ?? '';
  await hydrated(edit);
  await edit.hover();
  await expect(page.getByRole('tooltip')).toHaveText(editName);
  await page.mouse.move(0, 0, { steps: 10 });
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(async () => {
    await edit.blur();
    await edit.focus();
    await expect(page.getByRole('tooltip')).toHaveText(editName, { timeout: 1000 });
  }).toPass();
  // Escape hides the tooltip and keeps the preview.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(preview).toBeVisible();
  await expect(top.getByRole('button', { name: /^Leave out the draft for / })).toBeVisible();

  // Scenario: Editing one draft makes it a person's view.
  await page.keyboard.press('Enter');
  const higher = top.getByRole('radio', { name: 'Should be higher', exact: true });
  await higher.locator('xpath=..').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Should be higher');
  await higher.locator('xpath=..').click();
  await expect(top.getByText('Your view: Should be higher')).toBeVisible();
  const confirm = preview.getByRole('button', { name: 'Confirm all' });
  await expect(confirm).toBeDisabled();
  await top.getByLabel(/^Why should .* rank higher\? \(required\)$/).fill(REASON);
  await expect(confirm).toBeEnabled();
  await expectAccessibleInBothThemes(page);
  await expectKeyboardPath(page);

  await confirm.click();
  await expect(preview).toHaveCount(0, { timeout: 30_000 });
  await expect(ai).toBeFocused();
  // Five stored: four drafts unchanged (three agree, one higher) and the edited one; the blank card stores nothing.
  const summary = page.getByRole('region', { name: 'Agreement so far' });
  await expect(summary).toContainText('3 of 6');
  await expect(summary).toContainText('4 drafted by AI');
  await expect(stageLine(page)).toHaveAccessibleName('5. Calibrate 3 of 6 agreed');
  await expect(view(cards(page).first(), 'Should be higher')).toBeChecked();
  await expect(view(cards(page).nth(4), 'Agree')).not.toBeChecked();

  // Scenario: Confirming drafts changes no ranking.
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(ranking(page)).toBeVisible();
  await expect.poll(() => ranking(page).innerText()).toBe(rankingBefore);

  // Scenario: The whole task fails (no draft for any of Data Analyst's three): the page says so; the cards stay ready.
  await page.goto(`/app/jobs/${smallJob}/calibrate`);
  const again = page.getByRole('button', { name: 'Calibrate with AI' });
  await hydrated(again);
  await again.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Credalent could not' })).toHaveText(
    'Credalent could not draft views this time. You can still record them yourself.',
    { timeout: 30_000 },
  );
  await expect(cards(page)).toHaveCount(3);
  await expect(stageLine(page)).toHaveAccessibleName('5. Calibrate Optional');

  // No URL carries a reason or a name.
  for (const url of urls) {
    expect(url).not.toContain(REASON.slice(0, 20));
    for (const person of PEOPLE) expect(url).not.toContain(person);
  }
});

// AIV-P2-072, the J2 step "Calibrate": its suggested scoring guide change, in a workspace of its own. The fake model
// (tests/e2e/ai-fixtures.json) answers the reason below with Product judgement from 40% to 45%, taking 5% from Python
// service engineering. Substitution: the job's approved version is 1, so the artboard's "version 3" is version 2 here.
const SUGGEST = 'Product judgement shows in the pricing launch.';

test('J2 Calibrate: a suggested scoring guide change, proposed as version 2; the ranking stays on version 1', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const stamp = Date.now();
  const creator = `ap+suggest-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(creator, `Suggest ${stamp}`);
  // The creator, an admin, is the job's hiring owner, so the sent line names them.
  const jobId = await jobWith(creatorUserId, workspaceId, 'Senior AI Engineer', PEOPLE, stamp, creatorUserId);

  await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(ranking(page)).toBeVisible({ timeout: 30_000 });
  // The table first draws as its loading shape (aria-busy), not the rows: snapshot the rows.
  await expect(ranking(page)).not.toHaveAttribute('aria-busy', 'true', { timeout: 30_000 });
  const rankingBefore = await ranking(page).innerText();

  // Nobody has disagreed yet: nothing to suggest, and no model is asked.
  await page.goto(`/app/jobs/${jobId}/calibrate`);
  const section = page.getByRole('region', { name: 'Suggested scoring guide change' });
  await expect(section).toContainText('No scoring guide change suggested.', { timeout: 30_000 });
  const last = cards(page).last();
  await hydrated(view(last, 'Should be higher'));
  await press(last, 'Should be higher');
  const field = last.getByLabel(/^Why should .* rank higher\? \(required\)$/);
  await field.fill(SUGGEST);
  await field.blur();
  await expect(last.getByText('Saved', { exact: true })).toBeVisible();

  // Scenario: The suggestion and its effect.
  await expect(section).toContainText('From your disagreement');
  await expect(section).toContainText('Product judgement from 40% to 45%, taking 5% from Python service engineering.');
  await expect(section).toContainText(
    /Effect: .+ (moves from #\d+ to #\d+|stays at #\d+)\. The top three (stay the same|change)\./,
  );
  const propose = section.getByRole('button', { name: 'Propose as scoring guide version 2' });
  await expect(section.getByRole('button', { name: 'Keep version 1' })).toBeVisible();
  await propose.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Propose as scoring guide version 2');
  await page.mouse.move(0, 0, { steps: 10 });
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expectAccessibleInBothThemes(page);

  // Scenario: Propose a new version, by keyboard: the tooltip shows on focus, Enter sends it, and focus stays in the
  // section; the sent state is in words and the buttons are gone.
  await expect(async () => {
    await propose.blur();
    await propose.focus();
    await expect(page.getByRole('tooltip')).toHaveText('Propose as scoring guide version 2', { timeout: 1000 });
  }).toPass();
  await page.keyboard.press('Enter');
  // The member's name until they set one: their email's local part, as the sign-in gave it.
  const sent = `Version 2 sent to ${creator.split('@')[0]} for approval. Version 1 stays in force until then.`;
  await expect(section.getByRole('status')).toHaveText(sent);
  await expect(section.getByRole('heading', { name: 'Suggested scoring guide change' })).toBeFocused();
  await expect(section.getByRole('button')).toHaveCount(0);
  await expectAccessibleInBothThemes(page);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Suggested scoring guide change' }).getByRole('status')).toHaveText(
    sent,
    { timeout: 30_000 },
  );

  // Every backed score and rank still comes from version 1; the draft waits on the scoring guide page.
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(ranking(page)).toBeVisible();
  await expect.poll(() => ranking(page).innerText()).toBe(rankingBefore);
  await page.goto(`/app/jobs/${jobId}/rubric`);
  await expect(page.getByText('From calibration').first()).toBeVisible({ timeout: 30_000 });
});
