import { createHash, createHmac } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createIntake, findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-090, a step of J3: schedule, preview the candidate's invitation, "Send invitation", "Sent"; then her signed
// "Ask us to delete your data" link. A workspace of its own: a Senior AI Engineer job with an approved scoring guide and
// Round 1 interviews with no time yet for Sara Al Qahtani and Arjun Menon. The email is queued (OUTBOUND on); nothing
// is delivered here. Synthetic cast (personas.md).

// Sara's link as her email carries it (AIV-P1-408): version 1 | expiresAt | the ids | HMAC, signed with the e2e server's
// DELETE_LINK_KEYS (playwright.config.ts) as modules/notifications/src/infrastructure/deleteLink.ts signs it. Its
// composition is not imported: it loads the JSX email templates, which this package does not compile.
const E2E_DELETE_KEY = Buffer.from('e2e-only-delete-link-key-32byte!');
function deleteToken(workspace: string, candidate: string, expiresAt = Date.now() + 24 * 60 * 60 * 1000) {
  const signed = Buffer.alloc(37);
  signed.writeUInt8(1, 0);
  signed.writeUInt32BE(Math.floor(expiresAt / 1000), 1);
  Buffer.from(`${workspace}${candidate}`.replaceAll('-', ''), 'hex').copy(signed, 5);
  return Buffer.concat([signed, createHmac('sha256', E2E_DELETE_KEY).update(signed).digest()]).toString('base64url');
}

/** Sets the live code of the candidate's confirmation to `code`, stored as the app stores it (deletionCode.ts). */
const knownCode = (candidate: string, code: string) =>
  inWorkspace((tx) =>
    tx.execute(sql`update candidates.deletion_confirmation
      set code_hash = ${createHash('sha256').update(`${workspaceId}:${candidate}:${code}`).digest('hex')}
      where candidate_id = ${candidate}`),
  );

let creator: string;
let workspaceId: string;
const candidateIds: Record<string, string> = {};

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

const db = () => createDb(databaseUrl, { max: 1 });

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+invitation-${stamp}@example.com`;
  const created = await approvedWorkspace(creator, `Invitation ${stamp}`);
  workspaceId = created.workspaceId;
  const pool = db();
  try {
    const audit = createAudit(pool);
    const workspaces = createWorkspaces(pool, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const { approvedRubric } = createApprovedRubricReads();
    const interviews = createInterviews(workspaces, jobs, approvedRubric, findApplication);
    await workspaces.withWorkspace({ userId: created.creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the interview invitation.',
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
      for (const [i, displayName] of ['Sara Al Qahtani', 'Arjun Menon'].entries())
        await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName,
            identifiers: [
              { type: 'email', value: `${displayName.toLowerCase().replaceAll(' ', '.')}+${stamp}@example.com` },
              { type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') },
            ],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
      for (const application of await intake.listApplicationsForJob(ctx, job.id)) {
        const { interviewId } = await interviews.createInterview(ctx, {
          applicationId: application.applicationId,
          round: 1,
          interviewerUserId: created.creatorUserId,
          competencyIds: rubric.competencies.map((c) => c.id),
        });
        const [row] = await ctx.tx.execute<{ candidate_id: string }>(
          sql`select candidate_id from interviews.interview where id = ${interviewId}`,
        );
        candidateIds[application.displayName ?? ''] = row?.candidate_id ?? '';
      }
    });
  } finally {
    await pool.$client.end();
  }
});

test.describe.configure({ mode: 'serial' });

/** Runs `work` in the spec's workspace, as the app role (row-level security applies). */
async function inWorkspace<T>(work: Parameters<typeof withWorkspace<T>>[2]): Promise<T> {
  const pool = db();
  try {
    return await withWorkspace(pool, workspaceId, work);
  } finally {
    await pool.$client.end();
  }
}

/** Emails of `template` queued in the workspace: only Sara's invitation is ever sent here. */
const queued = async (template = 'interview-invitation') =>
  (
    await inWorkspace((tx) =>
      tx.execute<{ n: number }>(sql`select count(*)::int as n from notifications.message where template = ${template}`),
    )
  )[0]?.n ?? 0;

const requestsOf = async (candidate: string) =>
  (
    await inWorkspace((tx) =>
      tx.execute<{ requests: number; audited: number }>(sql`select
        (select count(*)::int from candidates.deletion_request where candidate_id = ${candidate}) as requests,
        (select count(*)::int from audit.entry where action = 'candidate.deletion_requested' and subject_id = ${candidate}) as audited`),
    )
  )[0];

/** Opens Schedule for `name`, fills next week at `time`, and saves; each candidate at their own hour, so none clash. */
async function schedule(page: import('@playwright/test').Page, name: string, time: string) {
  await page.goto('/app/interviews?show=list');
  await expect(() => page.getByRole('button', { name: `Schedule ${name}` }).click({ timeout: 1000 })).toPass();
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await dialog.getByLabel('Date').fill(new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
  await dialog.getByLabel('Time (Asia/Dubai)').fill(time);
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  return dialog.getByRole('region', { name: `Preview: invitation to ${name}` });
}

test('Scenario: Not now contacts nobody', async ({ page }) => {
  await signIn(page, { email: creator });
  const card = await schedule(page, 'Arjun Menon', '09:00');
  await expect(card).toContainText('Not sent yet');
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(
    page.getByText(
      'Scheduled. The interviewer has the scorecard link and a calendar file. The candidate has not been contacted.',
    ),
  ).toBeVisible();
  expect(await queued()).toBe(0);
  // AIV-P2-091: the interviewer is emailed on "Not now" too.
  expect(await queued('interview-scheduled')).toBe(1);
});

test('Scenario: The invitation is drafted as a preview, and Send invitation queues one email, by keyboard', async ({
  page,
}) => {
  await signIn(page, { email: creator });
  const card = await schedule(page, 'Sara Al Qahtani', '11:00');
  await expect(card).toContainText('Not sent yet');
  await expect(card).toContainText('An update on your application: Senior AI Engineer');
  await expect(card).toContainText('Round 1');
  await expect(card).toContainText('11:00 Gulf time');
  await expect(card).toContainText('About 45 minutes');
  await expect(card).toContainText('Reply to this email if this time does not suit you.');
  await expect(card).toContainText('Nothing changes until you confirm.');
  await expect(card).not.toContainText('Choose a time');
  await expectAccessible(page);
  // Keyboard: Send invitation is the card's first action.
  await card.getByRole('button', { name: 'Send invitation' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Sent. The candidate has the invitation, and replies come to you.')).toBeVisible();
  expect(await queued()).toBe(1);
  expect(await queued('interview-scheduled')).toBe(2);
});

for (const theme of themes)
  test(`Scenario: A fresh link asks for confirmation, and the code creates the request, by keyboard, axe clean (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    const sara = candidateIds['Sara Al Qahtani'] ?? '';
    const token = deleteToken(workspaceId, sara);
    const codeEmails = await queued('deletion-code');
    const first = (await requestsOf(sara))?.requests === 0;
    await page.goto(`/l/delete/${token}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Ask us to delete your data' })).toBeVisible();
    const field = page.getByLabel('Code from the email');
    if (first) {
      // The first run: a code is emailed to the address on file and no request exists yet.
      await expect(page.getByText('We sent a code to the email we have for you.')).toBeVisible();
      expect(await queued('deletion-code')).toBe(codeEmails + 1);
      expect(await requestsOf(sara)).toEqual({ requests: 0, audited: 0 });
      await expectAccessible(page);
      await field.fill('000000');
      await page.getByRole('button', { name: 'Confirm my request' }).click();
      await expect(page.getByText('That code is not right. Check the email and try again.')).toBeVisible();
      await knownCode(sara, '482913');
      await field.fill('482913');
      await field.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText('Request received. We will confirm by email.')).toBeVisible();
    } else {
      // The next run (the other theme) finds it already in, and sends no code.
      await expect(page.getByText('We already have your request. You do not need to ask again.')).toBeVisible();
      await expect(field).toHaveCount(0);
      expect(await queued('deletion-code')).toBe(codeEmails);
    }
    await expectAccessible(page);
    expect(await requestsOf(sara)).toEqual({ requests: 1, audited: 1 });
  });

test('Scenario: A tampered or expired link is refused with the same neutral page, and nothing is created', async ({
  page,
}) => {
  const arjun = candidateIds['Arjun Menon'] ?? '';
  const token = deleteToken(workspaceId, arjun);
  const changed = `${token.slice(0, 10)}${token[10] === 'A' ? 'B' : 'A'}${token.slice(11)}`;
  const expired = deleteToken(workspaceId, arjun, Date.now() - 1000);
  const codeEmails = await queued('deletion-code');
  for (const link of [changed, expired]) {
    await page.goto(`/l/delete/${link}`);
    await expect(page.getByText('This link has expired. Ask the recruiter for a new one.')).toBeVisible();
    await expect(page.getByLabel('Code from the email')).toHaveCount(0);
  }
  await expectAccessible(page);
  expect(await queued('deletion-code')).toBe(codeEmails);
  expect(await requestsOf(arjun)).toEqual({ requests: 0, audited: 0 });
});

// AIV-P1-310, after "Not now contacts nobody" booked Arjun at 09:00.
for (const theme of themes)
  test(`Scenario: Reschedule: the new time, audited with the old one, and no email to the candidate (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: creator });
    await page.goto('/app/interviews?show=list');
    const [from, to] = theme === 'light' ? ['09:00', '15:00'] : ['15:00', '09:00'];
    const invitations = await queued();
    const calendarFiles = await queued('interview-scheduled');
    const row = page.getByRole('row', { name: /Arjun Menon/ });
    await expect(row).toContainText(from);
    const open = page.getByRole('button', { name: 'Reschedule Arjun Menon' });
    await hydrated(open);
    await open.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Reschedule Round 1' });
    await expect(dialog.getByLabel('Time (Asia/Dubai)')).toHaveValue(from);
    await expectAccessible(page);
    await dialog.getByLabel('Time (Asia/Dubai)').fill(to);
    await page.keyboard.press('Enter');
    const card = dialog.getByRole('region', { name: 'Preview: invitation to Arjun Menon' });
    await expect(card).toContainText('An invitation you already sent shows the old time.');
    await card.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByText(/^Rescheduled\. The interviewer has an updated calendar file\./)).toBeVisible();
    await expect(row).toContainText(to);
    await expect(row).not.toContainText(from);
    expect(await queued()).toBe(invitations);
    expect(await queued('interview-scheduled')).toBe(calendarFiles + 1);
    const [entry] = await inWorkspace((tx) =>
      tx.execute<{ action: string; before: { scheduledAt: string }; after: { scheduledAt: string } }>(
        sql`select action, before, after from audit.entry order by seq desc limit 1`,
      ),
    );
    expect(entry?.action).toBe('interview.rescheduled');
    const utc = { '09:00': 'T05:00:00.000Z', '15:00': 'T11:00:00.000Z' } as Record<string, string>;
    expect(entry?.before.scheduledAt).toContain(utc[from ?? '']);
    expect(entry?.after.scheduledAt).toContain(utc[to ?? '']);
  });
