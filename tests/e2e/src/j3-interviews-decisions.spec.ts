import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace, type Tx } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import type { ClientView } from '@credalent/decisions';
import { createDecisions } from '@credalent/decisions/composition';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake, findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expand, expandAll, expectAccessible, hydrated, tickBox } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-033, journey J3 (interviews and decisions) as one flow, in a workspace of its own so no other spec's rows move
// (the harness "Demo" interview is read open by other specs). Three people are assessed at 55 from real evidence, as
// submit-scorecard.spec.ts sets them up; Daniel Novak has a Round 1 interview on "Retrieval and evaluation".
//
// Where the app differs from the ticket's illustrative Gherkin (the harness types the artboards' figures; this
// workspace computes its own with the assessment):
//  - Clearly shown adds Medium evidence to a claim that counted zero: "From 55 to 75 of 100 backed by evidence", ranking 75, not 55 to 61.
//  - The recording date is today's, not 18 Nov 2026.
//  - Recording decisions locks the pack, and a client can only answer an undecided pack: so the client chooses and
//    sends first, the recruiter sees it on My desk and records decisions, then the pack is shared again and the client
//    link shows the decisions, with "Candidates are not contacted from this page."
// AIV-P1-306: once the decisions are recorded, the results are emailed, with the report in the email itself. With email
// off the report is copied instead: pack-results.unconfigured.spec.ts.
// AIV-P1-472 and AIV-P1-473: the preview's "After" carries "Observed", as the result does; the round was planned on
// "Retrieval and evaluation" alone, so "Cost and reliability" is rated from "Other competencies in this job", Not shown
// with a note: on the profile it reads "Interview finding · Not shown in Round 1", never a claim, and the score holds;
// the retrieval source reads "Shown in interview" with its own limit, never the claim's.
// Serial: each step needs the one before it.
test.describe.configure({ mode: 'serial' });

const NAMES = ['Daniel Novak', 'Arjun Menon', 'Huda Al Mansoori'];
let recruiter: string;
let creatorUserId: string;
let workspaceId: string;
let packId: string;
let interviewId: string;

const competency = (name: string, weightPercent: number, levelNeeded: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded,
  type: 'mandatory',
  origin: 'from_description',
});

const modules = (db: ReturnType<typeof createDb>) => {
  const audit = createAudit(db);
  const workspaces = createWorkspaces(db, audit);
  const jobs = createJobs(workspaces, audit);
  const applied = createCandidateJobResolver(jobs);
  const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
  return {
    workspaces,
    jobs,
    assessment,
    intake: createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit),
    evidence: createEvidence(workspaces, audit, undefined, applied),
    decisions: createDecisions(workspaces, jobs, assessment, audit),
  };
};

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `alex+j3-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `J3 ${stamp}`);
  workspaceId = made.workspaceId;
  creatorUserId = made.creatorUserId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const { workspaces, jobs, intake, evidence, assessment } = modules(db);
    const { approvedRubric } = createApprovedRubricReads();
    const interviews = createInterviews(workspaces, jobs, approvedRubric, findApplication);
    await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the J3 journey.',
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
      const rubric = await approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const idOf = (name: string) => rubric.competencies.find((c) => c.name === name)?.id ?? '';
      for (const [i, name] of NAMES.entries()) {
        const { personId, applicationId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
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
        if (name === 'Daniel Novak')
          ({ interviewId } = await interviews.createInterview(ctx, {
            applicationId,
            round: 1,
            interviewerUserId: creatorUserId,
            competencyIds: [idOf('Retrieval and evaluation')],
          }));
      }
      // Under way, as the seed starts Daniel's: the list then offers "Open scorecard".
      await interviews.startInterview(ctx, interviewId);
    });
  } finally {
    await db.$client.end();
  }
});

/** `work` in this spec's workspace, past the app. */
async function inWorkspace<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, work);
  } finally {
    await db.$client.end();
  }
}

/** What the journey wrote or queued in this spec's workspace. */
const stored = () =>
  inWorkspace(async (tx) => {
    const n = async (query: ReturnType<typeof sql>) => Number((await tx.execute<{ n: number }>(query))[0]?.n);
    return {
      decisions: await n(sql`select count(*)::int as n from decisions.decision`),
      shared: await n(sql`select count(*)::int as n from notifications.message where template = 'pack-shared'`),
      results: await n(sql`select count(*)::int as n from notifications.message where template = 'pack-results'`),
      resultsAudited: await n(
        sql`select count(*)::int as n from audit.entry where action = 'pack.results_emailed' and subject_id = ${packId}`,
      ),
      // Anything that could reach a candidate: every template but the three to the recruiter's own side.
      toCandidates: await n(
        sql`select count(*)::int as n from notifications.message where template not in ('pack-shared', 'client-responded', 'pack-results')`,
      ),
    };
  });

/** Another link to the view the last share stored, as client-share.spec.ts makes it: the emailed token is sealed. */
async function linkToLatestShare(): Promise<string> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const { workspaces, decisions } = modules(db);
    return await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const [latest] = await ctx.tx.execute<{ view: ClientView }>(
        sql`select view from decisions.pack_share order by shared_at desc limit 1`,
      );
      if (!latest) throw new Error('Nothing was shared yet.');
      const [link] = (
        await decisions.sharePack(ctx, {
          reason: 'Client review',
          packId,
          recipients: [{ name: 'CPO, Payments', email: 'cpo.payments@example.com', view: latest.view }],
        })
      ).links;
      if (!link) throw new Error('No link was made.');
      return link.token;
    });
  } finally {
    await db.$client.end();
  }
}

const row = (page: Page, name: string) =>
  page.getByRole('table', { name: 'Ranked candidates' }).getByRole('row').filter({ hasText: name });
const group = (page: Page, name: string) => page.getByRole('radiogroup', { name: `Your decision for ${name}` });

/** Shares the open pack with one person from the preview; focus-safe against a click before hydration. */
async function sharePack(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Preview: share the pack' });
  await expect(async () => {
    await page.getByRole('button', { name: 'Share pack' }).click();
    await expect(dialog).toBeVisible({ timeout: 500 });
  }).toPass();
  const person = dialog.getByRole('group', { name: 'Person 1' });
  await person.getByRole('textbox', { name: 'Name' }).fill('CPO, Payments');
  await person.getByRole('textbox', { name: 'Email' }).fill('cpo.payments@example.com');
  await expect(dialog.getByText('Not sent yet')).toBeVisible();
  return dialog;
}

/** "Email the results" by keyboard, repeated until the page has hydrated. */
async function openResults(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Preview: email the results' });
  await expect(async () => {
    await page.getByRole('button', { name: 'Email the results' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible({ timeout: 500 });
  }).toPass();
  return dialog;
}

test('Scenario: J3 interviews and decisions', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await signIn(page, { email: recruiter });

  // Interviews: Daniel Novak's Round 1 is under way, opened from the list.
  await page.goto('/app/interviews?show=list');
  await expect(page.getByRole('heading', { level: 1, name: 'Interviews' })).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'Daniel Novak' }).getByRole('link', { name: 'Open scorecard' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/interviews/${interviewId}(\\?from=[\\w-]+)?$`));

  // Rate "Retrieval and evaluation" Clearly shown: the preview moves the evidence score, and nothing is applied yet.
  const card = page.getByRole('region', { name: /^Retrieval and evaluation/ });
  const ratings = page.getByRole('radiogroup', { name: /^Your assessment ?: Retrieval and evaluation$/ });
  const effect = page.getByRole('heading', { level: 2, name: 'Score if you submit now' }).locator('xpath=..');
  const clearly = ratings.getByRole('radio', { name: 'Clearly shown' });
  await hydrated(clearly);
  await expect(async () => {
    await clearly.focus();
    await page.keyboard.press('Space');
    await expect(clearly).toBeChecked({ timeout: 500 });
  }).toPass();
  await card.getByLabel('What you saw or heard').fill('Walked through the 200-question set he built');
  // AIV-P1-716: the preview is drawn on the review stage; the guide shows no score while interviewing.
  await page
    .getByRole('radiogroup', { name: 'Scorecard sections' })
    .getByText(/^Review and submit/)
    .click();
  await expect(effect.locator('[aria-live="polite"]')).toHaveText('From 55 to 75 of 100 backed by evidence.');
  // AIV-P1-472: the marker the submitted result carries, never "Projection"; the scorecard's own limit.
  await expect(effect.getByText('After: Observed')).toBeVisible();
  await expect(effect.getByText('After: Projection')).toHaveCount(0);
  await expect(effect.getByRole('img', { name: '75 of 100 backed by evidence after' })).toBeVisible();
  await expect(effect).toContainText('One interviewer saw this in the interview. Not checked by a second source.');

  // AIV-P1-473: every competency of the guide can be rated: the others are listed under their own heading, one at a time.
  await page
    .getByRole('radiogroup', { name: 'Scorecard sections' })
    .getByText(/^Interview guide/)
    .click();
  const list = page.getByRole('navigation', { name: 'Competencies' });
  await expect(list.getByRole('heading', { level: 3, name: 'Other competencies in this job' })).toBeVisible();
  await expect(list.getByRole('button', { name: /^Python service engineering/ })).toBeVisible();
  await list.getByRole('button', { name: /^Cost and reliability/ }).click();
  const cost = page.getByRole('region', { name: /^Cost and reliability/ });
  const notShown = page
    .getByRole('radiogroup', { name: /^Your assessment ?: Cost and reliability$/ })
    .getByRole('radio', { name: 'Not shown' });
  await notShown.focus();
  await page.keyboard.press('Space');
  await expect(notShown).toBeChecked();
  await cost.getByLabel('What you saw or heard').fill('Asked about the March incident; could not name what failed.');
  // A Not shown on a competency with nothing on file moves nothing: the score stays the shown one's.
  await page
    .getByRole('radiogroup', { name: 'Scorecard sections' })
    .getByText(/^Review and submit/)
    .click();
  await expect(effect.locator('[aria-live="polite"]')).toHaveText('From 55 to 75 of 100 backed by evidence.');
  await page.getByRole('radiogroup', { name: 'Next-stage recommendation' }).getByRole('radio').first().check();

  // Submit: the scorecard is logged and the ranking shows the new score.
  await page.getByRole('button', { name: 'Submit scorecard' }).click();
  await page.getByRole('button', { name: 'Confirm and submit' }).click();
  const confirmed = page.getByRole('status').filter({
    hasText: 'Scorecard submitted and logged. Daniel Novak’s assessment has been updated.',
  });
  await expect(confirmed).toBeVisible();
  // AIV-P1-472: the result carries the same marker the preview showed.
  await expect(page.getByRole('list', { name: 'Interview rounds' }).getByRole('listitem').first()).toContainText(
    /75 of 100 backed by evidence.*Observed/,
  );
  await confirmed.getByRole('link', { name: 'See the ranking' }).click();
  const ranking = page.getByRole('table', { name: 'Ranked candidates' });
  await expect(ranking.getByRole('checkbox', { name: 'Select all 3 shown' })).toBeVisible();
  await expect(row(page, 'Daniel Novak')).toContainText('75');
  await expectAccessible(page);

  // His profile: the scorecard source and the interviewer's finding, each with its own words (AIV-P1-472, AIV-P1-473).
  const rankingPath = new URL(page.url()).pathname;
  await row(page, 'Daniel Novak').getByRole('link', { name: 'Daniel Novak' }).first().click();
  await expect(page).toHaveURL(/\/app\/candidates\//);
  const open = async (name: string) => {
    const toggle = page.getByRole('button', { name: `Show the evidence for ${name}` });
    await expect(async () => {
      await toggle.click();
      await expect(page.getByRole('button', { name: `Hide the evidence for ${name}` })).toBeVisible({ timeout: 500 });
    }).toPass();
    return page.getByRole('article', { name });
  };
  const retrieval = await open('Retrieval and evaluation');
  await expect(retrieval.getByText('Shown in interview').first()).toBeVisible();
  await expect(retrieval).toContainText('One interviewer saw this in the interview. Not checked by a second source.');
  await expect(retrieval).not.toContainText('A claim until a document or a second source supports it.');
  const costCard = await open('Cost and reliability');
  await expect(costCard.getByText('Interview finding · Not shown in Round 1')).toBeVisible();
  await expect(costCard).toContainText('“Asked about the March incident; could not name what failed.”');
  await expect(costCard).not.toContainText(/Claim, not yet shown in work|A claim, not inspected work/);
  await page.goto(rankingPath);
  await expect(ranking.getByRole('checkbox', { name: 'Select all 3 shown' })).toBeVisible();

  // Build the decision pack from the ranking: a preview first, then confirm.
  for (const name of NAMES) await tickBox(ranking.getByRole('checkbox', { name: `Select ${name}` }));
  await page
    .getByRole('region', { name: 'Bulk actions' })
    .getByRole('button', { name: 'Add to decision pack' })
    .click();
  const packPreview = page.getByRole('dialog', { name: /^Preview: add 3 candidates to a decision pack/ });
  await packPreview.getByRole('textbox', { name: 'Pack name' }).fill('Round 2 shortlist');
  await packPreview.getByRole('button', { name: 'Add 3 to the pack' }).click();
  await expect(page.getByText('3 candidates added to Round 2 shortlist.')).toBeVisible();
  await page.getByRole('link', { name: 'Open the pack' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Round 2 shortlist: Senior AI Engineer' })).toBeVisible();
  packId = new URL(page.url()).pathname.split('/').at(-1) ?? '';
  const packPath = new URL(page.url()).pathname;
  // He joined after his scorecard, so the pack carries the 75, and his Round 1 result.
  const member = page.getByRole('region', { name: 'Daniel Novak' });
  await expect(member.getByRole('img', { name: /^75 of 100 backed by evidence/ })).toBeVisible();
  await expect(member.getByRole('list', { name: 'Interview results' })).toContainText(/^Round 1 · 1 scorecard/);

  // AIV-P1-306 Scenario Outline: Nothing is sent: the pack has no recorded decisions.
  const early = await openResults(page);
  await expect(early.getByRole('alert')).toHaveText('Record the decisions first.');
  await expect(early.getByRole('button', { name: 'Send email' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(early).toHaveCount(0);

  // Share with the client: nothing is sent until the preview is confirmed.
  // SAFETY: mutation check: counted shares after the confirm click instead of before -> the "shared is 0" check failed (1)
  const none = await stored();
  expect(none).toMatchObject({ decisions: 0, shared: 0, toCandidates: 0 });
  const first = await sharePack(page);
  expect((await stored()).shared).toBe(0);
  await first.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Client review');
  await first.getByRole('button', { name: 'Send link' }).click();
  await expect(first).toHaveCount(0);
  // The link history is in the collapsed "Links and access" section (AIV-P1-551).
  await expand(page, 'Show links and access');
  await expect(page.getByText(/CPO, Payments · shared/)).toBeVisible();
  expect((await stored()).shared).toBe(1);

  // The client opens the link signed out and answers every person; nobody is contacted.
  const client = await browser.newContext();
  const clientPage = await client.newPage();
  await clientPage.goto(`/share/${await linkToLatestShare()}`);
  const answer = (name: string) => clientPage.getByRole('radiogroup', { name: `Your answer for ${name}` });
  const choose = async (name: string, choice: string) => {
    const radio = answer(name).getByRole('radio', { name: choice });
    await expect(async () => {
      // AIV-P1-551: each person's answer is inside their row's "Review".
      const review = clientPage.getByRole('button', { name: `Review ${name}` });
      if (await review.count()) await review.click();
      await radio.focus();
      await clientPage.keyboard.press('Space');
      await expect(radio).toBeChecked({ timeout: 250 });
    }).toPass();
  };
  await choose('Daniel Novak', 'Interview');
  await expect(answer('Daniel Novak').getByRole('radio')).toHaveCount(3);
  await choose('Arjun Menon', 'Not now');
  await choose('Huda Al Mansoori', 'Interview');
  await clientPage.getByRole('button', { name: 'Review feedback' }).click();
  await clientPage.getByRole('button', { name: 'Send my choices' }).click();
  await expect(clientPage.getByText('Sent. Thank you, your recruiter will be in touch.')).toBeVisible();
  await client.close();
  expect((await stored()).toCandidates).toBe(0);

  // The recruiter sees the result on My desk, and on the pack.
  await page.goto('/app');
  await expect(page.getByText('Client decisions received: Senior AI Engineer')).toBeVisible();
  await page.getByRole('link', { name: 'Review client decisions: Senior AI Engineer' }).first().click();
  // The hiring owner's answers sit under each candidate's collapsed "Why" (AIV-P1-551).
  await expandAll(page, /^Show why for /);
  await expect(page.getByText('Client said: Interview').first()).toBeVisible();
  await expect(page.getByText('Client said: Hold')).toBeVisible();

  // Record decisions: a preview, each person's own reason, then the audit-trail line.
  await page.goto(packPath);
  for (const [name, option] of [
    ['Daniel Novak', /^Advance to Round 2$/],
    ['Arjun Menon', /^Hold$/],
    ['Huda Al Mansoori', /^Advance to Round 2$/],
  ] as const) {
    const radio = group(page, name).getByRole('radio', { name: option });
    await hydrated(radio);
    await expect(async () => {
      await radio.focus();
      await page.keyboard.press('Space');
      await expect(radio).toBeChecked({ timeout: 250 });
    }).toPass();
  }
  await page.getByRole('button', { name: 'Record decisions' }).click();
  const recording = page.getByRole('region', { name: 'Preview: record 3 decisions' });
  for (const name of NAMES)
    await recording
      .getByRole('textbox', { name: `Reason for ${name}` })
      .fill('Round 1 scorecard and evidence reviewed');
  expect((await stored()).decisions).toBe(0);
  await recording.getByRole('button', { name: 'Record 3 decisions' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Decisions recorded by you' })).toContainText(
    /^Decisions recorded by you on \d{1,2} [A-Z][a-z]+ \d{4} and added to the audit trail\./,
  );
  expect(await stored()).toMatchObject({ decisions: 3, toCandidates: 0 });

  // Share again, now with the decisions: the client's link shows them, with no reply form, and contacts nobody.
  await page.reload();
  const second = await sharePack(page);
  await second.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Client review');
  await second.getByRole('button', { name: 'Send link' }).click();
  await expect(second).toHaveCount(0);
  expect((await stored()).shared).toBe(2);
  expect((await stored()).toCandidates).toBe(0);
});

// Found by this journey: the client layout did not pass the `interviews` messages, so a decided pack with a held
// interview answered "Something went wrong".
test('Scenario: the client view shows the decisions and "Candidates are not contacted from this page."', async ({
  browser,
}) => {
  const decided = await browser.newContext();
  const decidedPage = await decided.newPage();
  await decidedPage.goto(`/share/${await linkToLatestShare()}`);
  await expect(decidedPage.getByText('Candidates are not contacted from this page.')).toBeVisible();
  await expect(async () => {
    const review = decidedPage.getByRole('button', { name: /^Review (?!feedback)/ }).first();
    if (await review.count()) await review.click();
    await expect(decidedPage.getByText(/^Decision: /).first()).toBeVisible({ timeout: 250 });
  }).toPass();
  await expect(decidedPage.getByText('Decision: Advance to Round 2').first()).toBeVisible();
  await expect(decidedPage.getByRole('button', { name: 'Review feedback' })).toHaveCount(0);
  await decided.close();
  expect((await stored()).toCandidates).toBe(0);
});

test('AIV-P1-306 Scenarios: preview, confirm, send the results; an email that does not arrive', async ({ page }) => {
  await signIn(page, { email: recruiter });
  const [{ job_id: jobId } = { job_id: '' }] = await inWorkspace((tx) =>
    tx.execute<{ job_id: string }>(sql`select job_id from decisions.pack where id = ${packId}`),
  );
  await page.goto(`/app/jobs/${jobId}/packs/${packId}`);
  const dialog = await openResults(page);
  const email = dialog.getByRole('region', { name: 'The email' });
  await expect(email).toContainText(/Subject\s*Interview results: Senior AI Engineer/);
  await expect(email).toContainText(/Decisions recorded by .+ on \d{1,2} [A-Z][a-z]+ \d{4}/);
  // The preview is the real email in a sandboxed frame (AIV-P1-551): read its text there.
  const body = email.frameLocator('iframe').locator('body');
  // In the pack's order, whatever their decision: Daniel's 75 first.
  await expect(body).toContainText(new RegExp(NAMES.join('[\\s\\S]*')));
  await expect(body).toContainText('Advance to Round 2');
  await expect(body).toContainText('75 of 100 backed by evidence · up to 75 if claims hold');
  await expect(body).toContainText('Round 1 · 1 scorecard');
  // Nobody wrote his summary here (no worker), so his competencies are listed, each with its source.
  await expect(body).toContainText('Python service engineering: Backed 5 of 5 · job needs Advanced (4 of 5)');
  await expect(body).toContainText('Source: the assessment');
  await expect(body).toContainText('Ranking orders attention. A person made every decision here.');
  // Never the scorecard's note, the CV's words or the recorded reason.
  await expect(body).not.toContainText(/200-question|71% to 88%|evidence reviewed|Recommendation/);
  await expect(dialog).toContainText('You cannot unsend this email.');

  const people = [
    ['Hassan Barakat', 'hassan.barakat@example.com'],
    ['Panel lead', 'panel.lead@example.com'],
  ] as const;
  await dialog.getByRole('button', { name: 'Add another person' }).click();
  for (const [i, [name, address]] of people.entries()) {
    const person = dialog.getByRole('group', { name: `Person ${i + 1}` });
    await person.getByRole('textbox', { name: 'Name' }).fill(name);
    await person.getByRole('textbox', { name: 'Email' }).fill(address);
  }
  expect(await stored()).toMatchObject({ results: 0, resultsAudited: 0 });

  // Confirm by keyboard, pressed twice: each recipient has one email and one audit entry.
  await dialog.getByRole('button', { name: 'Send email' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  // AIV-P1-551: the results emailed sit in the collapsed "Links and access".
  await expand(page, 'Show links and access');
  const sent = page.getByRole('region', { name: 'Results emailed' }).getByRole('listitem');
  await expect(sent).toHaveText([/^Panel lead · .+Sending$/, /^Hassan Barakat · .+Sending$/]);
  expect(await stored()).toMatchObject({ results: 2, resultsAudited: 2, toCandidates: 0 });

  // The worker's send and the mail service's bounce report, as they mark the send log (proven on PostgreSQL in
  // tests/integration/src/pack-results.test.ts).
  await inWorkspace((tx) =>
    tx.execute(sql`update notifications.message m set status = case when e.note = 'Hassan Barakat' then 'bounced' else 'sent' end
      from audit.entry e where e.action = 'pack.results_emailed' and e.after->>'messageId' = m.id::text`),
  );
  await page.reload();
  await expand(page, 'Show links and access');
  await expect(sent).toHaveText([/^Panel lead · .+Sent$/, /^Hassan Barakat · .+Not delivered$/]);
});
