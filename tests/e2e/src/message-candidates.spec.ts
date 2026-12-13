import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace, type Tx } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createDecisions } from '@credalent/decisions/composition';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Locator, Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes, volatile } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P2-073 and AIV-P2-074, journey J3 after the decisions: the recruiter records them on the pack (nothing is sent),
// opens "Review and send them", previews and sends the decision emails from Message candidates, sees "Not delivered" on
// the one that bounced and the email on the candidate's profile; then selects three on the ranking, chooses "Message"
// (nothing sent), and sends her own message. An interviewer on the job gets no Message and a 403. Email is on here
// (OUTBOUND); "Copy email" with it off is message-candidates.unconfigured.spec.ts. Nothing is delivered: the emails are
// queued. A workspace of its own; synthetic cast only (personas.md). The job has no round plan and no interview held, so
// "Advance" names "the next stage" where the ticket's example names Round 2; a held Round 1 naming Round 2 is proven on
// PostgreSQL (tests/integration/src/message-candidates.test.ts).
test.describe.configure({ mode: 'serial' });

const DECIDED = [
  ['Sara Al Qahtani', 'Advance to the next stage'],
  ['Arjun Menon', 'Advance to the next stage'],
  ['Huda Al Mansoori', 'Advance to the next stage'],
  ['Maria Santos', 'Do not advance'],
  ['Priya Nair', 'Hold'],
] as const;
let recruiter: string;
let interviewer: string;
let workspaceId: string;
let jobId: string;
let packId: string;
const people: Record<string, { personId: string; applicationId: string }> = {};

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `ayesha+message-${stamp}@example.com`;
  interviewer = `rami+message-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Message ${stamp}`);
  workspaceId = made.workspaceId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const interviewerId = await syntheticUser(db, interviewer);
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    const decisions = createDecisions(workspaces, jobs, assessment, audit);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, workspaceId, async (ctx) => {
      await ctx.tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
        (${workspaceId}, ${interviewerId}, 'interviewer', 'active')`);
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for decision emails.',
        synthetic: true,
      });
      jobId = job.id;
      await workspaces.grantJobAccess(ctx, { userId: interviewerId, jobId });
      const saved = await jobs.saveRubric(ctx, jobId, {
        successStatement: 'Ships reliable AI features.',
        competencies: [
          {
            name: 'Python service engineering',
            evidenceExpected: 'Evidence of python service engineering',
            weightPercent: 100,
            levelNeeded: 3,
            type: 'mandatory',
            origin: 'from_description',
          },
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, jobId);
      if (!rubric) throw new Error('The rubric was not approved.');
      for (const [i, [name]] of DECIDED.entries()) {
        const first = name.split(' ')[0]?.toLowerCase();
        const { personId, applicationId } = await receiveConfirmed(intake, ctx, {
          jobId,
          person: {
            displayName: name,
            identifiers: [
              { type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') },
              { type: 'email', value: `${first}.${stamp}@example.com` },
            ],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        people[name] = { personId, applicationId };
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
              competencies: [{ jobId, competencyId: rubric.competencies[0]?.id ?? '', level: 4 }],
            },
          ],
          synthetic: true,
        });
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, jobId),
        });
      }
      ({ packId } = await decisions.createPack(ctx, {
        reason: 'Shortlist for the hiring decision',
        jobId,
        name: 'Round 2 shortlist: Senior AI Engineer',
        members: Object.values(people).map(({ personId }) => ({ candidateId: personId })),
      }));
    });
  } finally {
    await db.$client.end();
  }
});

async function inWorkspace<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, work);
  } finally {
    await db.$client.end();
  }
}

/** The candidate emails queued and their audit entries, by template and action. */
const stored = () =>
  inWorkspace(async (tx) => ({
    emails: [
      ...(await tx.execute<{ template: string; candidate_id: string }>(
        sql`select template, candidate_id from notifications.message where candidate_id is not null order by created_at, id`,
      )),
    ].map((r) => `${r.template}:${Object.keys(people).find((n) => people[n]?.personId === r.candidate_id)}`),
    audited: Number(
      (
        await tx.execute<{ n: number }>(
          sql`select count(*)::int as n from audit.entry where action like 'candidate.email%'`,
        )
      )[0]?.n,
    ),
  }));

const group = (page: Page, name: string) => page.getByRole('radiogroup', { name: `Your decision for ${name}` });

/** Picks a radio by keyboard, as a person would; again until hydration keeps it. */
const choose = (radio: Locator) =>
  expect(async () => {
    await radio.focus();
    await radio.page().keyboard.press('Space');
    await expect(radio).toBeChecked({ timeout: 250 });
  }).toPass();

const accessible = async (page: Page) => {
  for (const theme of themes) {
    await page.evaluate((value) => {
      document.documentElement.dataset['theme'] = value;
    }, theme);
    await expectAccessible(page);
  }
};

test('Scenarios: The pack points to the drafts, Review and send the advance emails, by keyboard', async ({ page }) => {
  await signIn(page, { email: recruiter });
  await page.goto(`/app/jobs/${jobId}/packs/${packId}`);
  await expect(page.getByRole('heading', { level: 2, name: 'Round 2 shortlist: Senior AI Engineer' })).toBeVisible();
  for (const [name, option] of DECIDED) {
    const radio = group(page, name).getByRole('radio', { name: option });
    await expect(async () => {
      await radio.focus();
      await page.keyboard.press('Space');
      await expect(radio).toBeChecked({ timeout: 250 });
    }).toPass();
  }
  const recording = page.getByRole('region', { name: 'Preview: record 5 decisions' });
  // A click before hydration opens nothing.
  await hydrated(page.getByRole('button', { name: 'Record decisions' }));
  await page.getByRole('button', { name: 'Record decisions' }).click();
  await expect(recording).toBeVisible();
  for (const [name] of DECIDED)
    await recording.getByRole('textbox', { name: `Reason for ${name}` }).fill('Round 1 scorecard reviewed');
  await recording.getByRole('button', { name: 'Record 5 decisions' }).click();
  // Scenario: The pack points to the drafts, nothing is sent. One email per Advance and Do not advance; Hold has none.
  await expect(page.getByRole('status').filter({ hasText: 'Decisions recorded by you' })).toContainText(
    /^Decisions recorded by you on \d{1,2} [A-Z][a-z]+ \d{4} and added to the audit trail\. 4 decision emails are ready\. Review and send them/,
  );
  expect(await stored()).toEqual({ emails: [], audited: 0 });

  await page.getByRole('link', { name: 'Review and send them' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/jobs/${jobId}/message\\?pack=${packId}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Message candidates' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Decision: through to the next round' })).toBeChecked();
  // AIV-P1-515: R-Message's head line and its messages by group, each draft quoted; nothing sent from here.
  await expect(
    page.getByText('Drafted from your decisions. Nothing is sent until you press Send.', { exact: false }),
  ).toBeVisible();
  const groups = page.getByRole('region', { name: '2 messages, 4 people' });
  await expect(groups.getByRole('heading', { level: 3 })).toHaveText([
    'Through to the next round',
    'Still deciding',
    'Not taken forward',
  ]);
  // "Send all 4" only opens the preview of every group; closing it sends nothing (AGENTS.md 1.5).
  await groups.getByRole('button', { name: 'Send all 4' }).click();
  const all = page.getByRole('dialog', { name: 'Send 4 emails?' });
  await expect(all).toContainText('To: Sara Al Qahtani · Arjun Menon · Huda Al Mansoori');
  await expect(all).toContainText('To: Maria Santos');
  await expect(all).not.toContainText('Priya Nair');
  await all.getByRole('button', { name: 'Back to edit' }).click();
  await expect(all).toBeHidden();
  expect(await stored()).toEqual({ emails: [], audited: 0 });
  await groups.getByRole('button', { name: 'Show the draft for Not taken forward' }).click();
  await expect(groups.getByRole('button', { name: 'Write this message' })).toBeVisible();
  const to = page.getByRole('region', { name: 'To 3 people' });
  await expect(to).toContainText(/Recorded by ayesha\+message-\d+, \d{1,2} [A-Z][a-z]{2}/);
  await expect(to.getByRole('listitem')).toHaveText([
    'Sara Al QahtaniDecision: advance to the next stageDecision recorded',
    'Arjun MenonDecision: advance to the next stageDecision recorded',
    'Huda Al MansooriDecision: advance to the next stageDecision recorded',
  ]);
  const preview = page.getByRole('region', { name: 'Preview' });
  await expect(preview).toContainText('Subject: An update on your application: Senior AI Engineer');
  await expect(preview).toContainText('Dear Sara,');
  await expect(preview).toContainText('YOU ARE THROUGH TO THE NEXT STAGE');
  await choose(preview.getByRole('radio', { name: 'Huda Al Mansoori' }));
  await expect(preview).toContainText('Dear Huda,');
  // Only her own details: past "Preview as" (the names to switch between), no other person, score or reason.
  expect((await preview.textContent())?.split('Subject:')[1]).not.toMatch(
    /Sara|Arjun|score|Round 1 scorecard reviewed/,
  );
  await accessible(page);

  // Scenario: The decision and the next step only: a name or a score in the subject is refused before anything leaves.
  const subject = page.getByRole('textbox', { name: 'Subject' });
  await subject.fill('Sara, you scored 75');
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Remove names and scores from the subject line');
  await expect(page.getByRole('button', { name: 'Review and send' })).toBeDisabled();
  await subject.fill('An update on your application: Senior AI Engineer');

  // Review and send by keyboard; "Send" pressed twice sends once.
  await page.getByRole('button', { name: 'Review and send' }).focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('region', { name: 'Send these emails?' });
  await expect(card).toContainText(
    /Each person gets their own email from ayesha\+message-\d+ via Message \d+\. A copy is kept on each candidate’s timeline\. You cannot unsend an email once it has gone\./,
  );
  await accessible(page);
  expect((await stored()).emails).toEqual([]);
  await card.getByRole('button', { name: 'Send' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Sent.' })).toHaveText(
    'Sent. Replies will come to your inbox, and each candidate’s timeline shows the email. Back to the ranking',
  );
  expect(await stored()).toEqual({
    emails: ['decision-advance:Sara Al Qahtani', 'decision-advance:Arjun Menon', 'decision-advance:Huda Al Mansoori'],
    audited: 3,
  });

  // "Decision: not taken forward" for Maria, on the same page, sent once too.
  await choose(page.getByRole('radio', { name: 'Decision: not taken forward' }));
  await expect(page.getByRole('region', { name: 'To 1 person' })).toContainText('Maria SantosDecision: do not advance');
  await expect(page.getByRole('region', { name: 'Preview' })).toContainText('YOUR APPLICATION IS NOT GOING FURTHER');
  await page.getByRole('button', { name: 'Review and send' }).click();
  await page.getByRole('region', { name: 'Send these emails?' }).getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Sent.' })).toBeVisible();
  expect((await stored()).emails).toContain('decision-not-advanced:Maria Santos');
});

test('Scenario: Email failure: his row shows "Not delivered", the others are unaffected; the profile lists the email', async ({
  page,
}) => {
  // The mail service's report on Arjun's email, as it marks the send log (proven on PostgreSQL in the notifications suite).
  await inWorkspace((tx) =>
    tx.execute(
      sql`update notifications.message set status = 'failed' where candidate_id = ${people['Arjun Menon']?.personId}`,
    ),
  );
  await signIn(page, { email: recruiter });
  await page.goto(`/app/jobs/${jobId}/message?pack=${packId}`);
  await expect(page.getByRole('region', { name: 'To 3 people' }).getByRole('listitem')).toHaveText([
    'Sara Al QahtaniDecision: advance to the next stageSending',
    'Arjun MenonDecision: advance to the next stageNot delivered',
    'Huda Al MansooriDecision: advance to the next stageSending',
  ]);
  await page.goto(`/app/candidates/${people['Sara Al Qahtani']?.personId}?job=${jobId}`);
  const emails = page.getByRole('region', { name: 'Emails' });
  await expect(emails.getByRole('listitem')).toHaveText([
    /^Decision: through to the next round · \d{1,2} [A-Z][a-z]+ \d{4}Sending$/,
  ]);
  await accessible(page);
});

for (const theme of themes) {
  test(`Message candidates against the artboard (${theme})`, async ({ page, context, baseURL }) => {
    const chosen = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori'];
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: recruiter });
    await page.goto(`/app/jobs/${jobId}/message?selected=${chosen.map((n) => people[n]?.applicationId).join(',')}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('heading', { level: 1, name: 'Message candidates' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'To 3 people' })).toBeVisible();
    // The sender's name carries this run's timestamp.
    await expect(page).toHaveScreenshot(`message-candidates-${theme}.png`, {
      fullPage: true,
      mask: [...volatile(page), page.getByText(/ayesha\+message/)],
    });
  });
}

test('Scenario: Message from the ranking lands on Message candidates, nothing sent; then write and send to three', async ({
  page,
}) => {
  const chosen = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori'];
  const before = await stored();
  await signIn(page, { email: recruiter });
  await page.goto(`/app/jobs/${jobId}/candidates?selected=${chosen.map((n) => people[n]?.applicationId).join(',')}`);
  const bar = page.getByRole('region', { name: 'Bulk actions' });
  await hydrated(bar.getByRole('button', { name: 'Message' }));
  await bar.getByRole('button', { name: 'Message' }).click();
  await expect(page).toHaveURL(/\/message\?selected=/);
  await expect(page.getByRole('radio', { name: 'Your own message' })).toBeChecked();
  const to = page.getByRole('region', { name: 'To 3 people' });
  await expect(to).toContainText('The 3 you selected in the ranking');
  await expect(to.getByText('Selected in the ranking', { exact: true })).toHaveCount(3);
  await expect(page.getByRole('group', { name: 'Personal fields:' }).getByRole('button')).toHaveText([
    'First name',
    'Job',
  ]);
  expect(await stored()).toEqual(before);
  await accessible(page);

  // Scenario: Cancel sends nothing, and the ranking keeps the selection.
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(new RegExp(`/candidates\\?selected=${people['Sara Al Qahtani']?.applicationId}`));
  await page.goBack();

  // Scenario: Write and send to three.
  await page.getByRole('textbox', { name: 'Subject' }).fill('Interview dates have moved: Senior AI Engineer');
  await page
    .getByRole('textbox', { name: 'Opening paragraph' })
    .fill('Round 2 interviews have moved to the week of 1 December.');
  const preview = page.getByRole('region', { name: 'Preview' });
  await expect(preview).toContainText('INTERVIEW DATES HAVE MOVED');
  await expect(preview).toContainText('Dear Sara,');
  await page.getByRole('button', { name: 'Review and send' }).click();
  await page.getByRole('region', { name: 'Send these emails?' }).getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Sent.' })).toBeVisible();
  const after = await stored();
  expect(after.emails.filter((e) => e.startsWith('recruiter-message:'))).toEqual(
    chosen.map((n) => `recruiter-message:${n}`),
  );
  expect(after.audited).toBe(before.audited + 3);
});

// AIV-P2-075: "Tomorrow at 09:00, Gulf time" holds the email; the candidate's profile shows when it goes, and "Cancel"
// takes it back before then, audited. Priya (on hold) gets the recruiter's own message.
test('Scenarios: Schedule for tomorrow, then cancel before it goes, by keyboard', async ({ page }) => {
  const priya = people['Priya Nair'];
  const scheduled = () =>
    inWorkspace(async (tx) => ({
      emails: [
        ...(await tx.execute<{ status: string; send_after: string | null }>(
          sql`select status, send_after from notifications.message where candidate_id = ${priya?.personId}`,
        )),
      ].map((r) => ({ status: r.status, at: r.send_after && new Date(r.send_after).toISOString() })),
      cancelled: Number(
        (
          await tx.execute<{ n: number }>(
            sql`select count(*)::int as n from audit.entry where action = 'candidate.email_cancelled'`,
          )
        )[0]?.n,
      ),
    }));
  await signIn(page, { email: recruiter });
  await page.goto(`/app/jobs/${jobId}/message?selected=${priya?.applicationId}`);
  await page.getByRole('textbox', { name: 'Subject' }).fill('Interview dates have moved: Senior AI Engineer');
  await page
    .getByRole('textbox', { name: 'Opening paragraph' })
    .fill('Round 2 interviews have moved to the week of 1 December.');
  const when = page.getByRole('radiogroup', { name: 'When' });
  await expect(when.getByRole('radio', { name: 'Send now' })).toBeChecked();
  await choose(when.getByRole('radio', { name: 'Tomorrow at 09:00, Gulf time' }));
  await accessible(page);
  await page.getByRole('button', { name: 'Review and send' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('region', { name: 'Send these emails?' }).getByRole('button', { name: 'Send' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Scheduled for' })).toHaveText(
    'Scheduled for tomorrow at 09:00, Gulf time. Until then you can cancel it on each candidate’s profile. Back to the ranking',
  );
  // Nothing goes now: the email waits, queued, for 09:00 Gulf time (05:00 UTC).
  const held = await scheduled();
  expect(held.emails).toEqual([{ status: 'queued', at: expect.stringMatching(/T05:00:00\.000Z$/) }]);

  await page.goto(`/app/candidates/${priya?.personId}?job=${jobId}`);
  const emails = page.getByRole('region', { name: 'Emails' });
  await expect(emails.getByRole('listitem')).toHaveText([
    /^Your own message · \d{1,2} [A-Z][a-z]+ \d{4}Scheduled for \d{1,2} [A-Z][a-z]{2}, 09:00 Gulf timeCancel$/,
  ]);
  await accessible(page);
  const cancel = emails.getByRole('button', {
    name: /^Cancel the email scheduled for \d{1,2} [A-Z][a-z]{2}, 09:00 Gulf time$/,
  });
  await hydrated(cancel);
  await cancel.focus();
  await page.keyboard.press('Enter');
  await expect(emails.getByRole('listitem')).toHaveText([/^Your own message · \d{1,2} [A-Z][a-z]+ \d{4}Not sent$/]);
  // The button it was on is gone: focus moves to the list's heading, and the outcome is announced.
  await expect(emails.getByRole('heading', { name: 'Emails' })).toBeFocused();
  await expect(emails.getByRole('status')).toHaveText('Cancelled. It will not be sent.');
  expect(await scheduled()).toEqual({ emails: [{ status: 'cancelled', at: held.emails[0]?.at }], cancelled: 1 });
});

test('Scenario: Interviewers do not get Message', async ({ page }) => {
  await signIn(page, { email: interviewer });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(page.getByRole('table', { name: 'Ranked candidates' })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Message' })).toHaveCount(0);
  await page.goto(`/app/jobs/${jobId}/message?selected=${people['Sara Al Qahtani']?.applicationId}`);
  await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toBeVisible();
});
