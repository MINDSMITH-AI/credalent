import { createHash } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withCandidateAccount, withWorkspace } from '@credalent/db';
import { createDb, type Db } from '@credalent/db/client';
import { createIdentity } from '@credalent/identity/composition';
import { createIntake, findApplication } from '@credalent/intake/composition';
import type { RoundPlan } from '@credalent/interviews';
import { createInterviews } from '@credalent/interviews/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { OperatorError, type OperatorRole } from '@credalent/ops';
import { createOperatorTeam } from '@credalent/ops/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, type Browser, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { choose } from './choose.ts';

// Helpers for specs that sign up a fresh workspace through the app (AIV-P1-001) and decide it in the operator console
// (AIV-P2-039), or make one approved through the contracts. While "New workspaces need approval" is on (the default,
// migration ops 0001), a sign-up waits.

export const PIA = 'pia.platform@example.com';
export const WAITING =
  'A Credalent operator reviews every new workspace (your company’s private space in Credalent) before it opens. You can sign out and come back once it is ' +
  'approved: your desk opens when you sign in.';

/** A new synthetic address signs in, creates workspace `name` and lands on its waiting page; its own browser context. */
export async function signUpWorkspace(browser: Browser, baseURL: string, email: string, name: string) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signIn(page, { email });
  await page.getByLabel('Company').fill(name);
  await choose(page.getByLabel('What do you hire for most?'), { label: 'AI and LLM engineering' });
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText(WAITING)).toBeVisible();
  return { page, context };
}

/** The workspace's row on /ops/approvals; `page` must be signed in as an operator. */
export const approvalRow = (page: Page, name: string) =>
  page.getByRole('table', { name: 'Workspaces waiting for approval' }).getByRole('row').filter({ hasText: name });

/**
 * Workspace `name`, signed up by `creatorEmail` and approved by Pia, made through the modules' contracts as seed.ts
 * makes the cast. Through the screens, the sign-up and the approval took half of a 30 s spec on a CI runner;
 * ops-approvals.spec.ts proves those screens. The creator lands in it on sign-in.
 */
export async function approvedWorkspace(
  creatorEmail: string,
  name: string,
): Promise<{ workspaceId: string; creatorUserId: string }> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    const creatorUserId = await syntheticUser(db, creatorEmail);
    const { id } = await workspaces.createWorkspace({
      name,
      company: name,
      hiringFocus: 'AI and LLM engineering',
      synthetic: true,
      needsApproval: true,
      creatorUserId,
    });
    await workspaces.changeStatus({
      operatorId: await syntheticUser(db, PIA),
      workspaceId: id,
      change: 'approve',
      reason: '',
    });
    return { workspaceId: id, creatorUserId };
  } finally {
    await db.$client.end();
  }
}

/** A Team plan of the artboards, saved and put on sale through the console: AED 1,450 a month, 10 members. */
export async function teamOnSale(page: Page, name: string) {
  await page.goto('/ops/billing/plans/new');
  await page.getByLabel('Plan name').fill(name);
  await page.getByLabel('One-line description').fill('For a hiring team.');
  await page.getByLabel('Price in AED').fill('1450');
  await page.getByLabel('Members included', { exact: true }).fill('10');
  await page.getByLabel('Live jobs', { exact: true }).fill('5');
  await page.getByLabel('Extra member').fill('120');
  await page.getByLabel('CVs read').fill('200');
  await page.getByLabel('Evidence checks').fill('500');
  await page.getByRole('button', { name: 'Preview pricing card' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Saved as a draft.');
  await page.goto('/ops/billing/plans');
  await page.getByRole('button', { name: `Put on sale: ${name}` }).click();
  const dialog = page.getByRole('dialog', { name: `Put ${name} on sale?` });
  await dialog.getByLabel('Reason').fill('Finance approved the pilot price');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${name} is on sale.` })).toBeVisible();
}

/** Puts `workspaceId` on a trial ending `endsOn`: the console starts one only from today (AIV-P5-056). */
export async function onTrial(workspaceId: string, endsOn: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`update workspaces.workspace set trial_ends_on = ${endsOn} where id = ${workspaceId}`),
    );
  } finally {
    await db.$client.end();
  }
}

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

/**
 * A job with an approved rubric in a workspace `approvedWorkspace` made, and `candidate`'s Round 1 interview on it with
 * the creator as interviewer: not scheduled yet, or `held`. `rounds` is the job's own round plan. With `jobId`, on that
 * job, which an earlier call made. With no `email` the candidate has none on record.
 */
export async function jobWithInterview(
  { workspaceId, creatorUserId }: { workspaceId: string; creatorUserId: string },
  {
    title,
    candidate,
    held = false,
    rounds,
    jobId,
    email,
  }: {
    title: string;
    candidate: string;
    held?: boolean;
    rounds?: RoundPlan;
    jobId?: string | undefined;
    email?: string;
  },
): Promise<{ jobId: string; interviewId: string }> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const { approvedRubric } = createApprovedRubricReads();
    const interviews = createInterviews(workspaces, jobs, approvedRubric, findApplication);
    return await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = jobId
        ? { id: jobId }
        : await jobs.createJob(ctx, {
            title,
            jobType: 'ai_llm_engineering',
            description: `${title}, synthetic e2e job for interviews.`,
            synthetic: true,
          });
      if (!jobId) {
        const saved = await jobs.saveRubric(ctx, job.id, {
          successStatement: 'Runs reliable services.',
          competencies: [competency('System design', 50), competency('Debugging', 50)],
        });
        const sent = await jobs.submitRubric(ctx, saved.id);
        await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      }
      if (rounds) await interviews.saveRoundPlan(ctx, job.id, rounds);
      const { applicationId } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: candidate,
          identifiers: [
            { type: 'cv_hash', value: crypto.randomUUID().replaceAll('-', '').padStart(64, '0') },
            ...(email ? [{ type: 'email' as const, value: email }] : []),
          ],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
      const { interviewId } = await interviews.createInterview(ctx, {
        applicationId,
        round: 1,
        interviewerUserId: creatorUserId,
        competencyIds: [],
      });
      // Held and submitted: the scorecard submit itself is submit-scorecard.spec.ts's.
      if (held)
        await ctx.tx.execute(sql`update interviews.interview set status = 'completed' where id = ${interviewId}`);
      return { jobId: job.id, interviewId };
    });
  } finally {
    await db.$client.end();
  }
}

/**
 * The templates of the emails queued for the decision on `creatorEmail`'s workspace (AIV-P2-039), caused by its id: read
 * inside that workspace, as the app does. The creator's active workspace is the one they signed up.
 */
export async function decisionEmails(creatorEmail: string): Promise<string[]> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [user] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${creatorEmail}`);
    const workspaceId = (await createWorkspaces(db, createAudit(db)).activeWorkspace(user?.id ?? '')) ?? '';
    const rows = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ template: string }>(
        sql`select template from notifications.message where caused_by = ${workspaceId}`,
      ),
    );
    return rows.map((row) => row.template);
  } finally {
    await db.$client.end();
  }
}

/**
 * An application a guest sent to the candidate-site employer's `title` before applying needed an account (AIV-P3-016), as it
 * was stored: the application, and its claim under the key candidate-accounts derives from the email they typed.
 */
export async function earlierGuestApplication(title: string, displayName: string, email: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const userId = await syntheticUser(db, 'employer@example.com');
    const workspaceId = (await workspaces.activeWorkspace(userId)) ?? '';
    const { jobId, personId } = await workspaces.withWorkspace({ userId }, workspaceId, async (ctx) => {
      const job = (await jobs.listJobs(ctx)).find((j) => j.title === title);
      if (!job) throw new Error(`seed.ts made no job "${title}"`);
      const received = await intake.receiveApplication(ctx, {
        jobId: job.id,
        source: 'careers_page',
        person: {
          displayName,
          synthetic: true,
          identifiers: [{ type: 'cv_hash', value: createHash('sha256').update(email).digest('hex') }],
        },
      });
      return { jobId: job.id, personId: received.personId };
    });
    const key = createHash('sha256').update(`guest-application:${email}`).digest('hex').slice(0, 32).split('');
    key[12] = '8';
    key[16] = ((Number.parseInt(key[16] ?? '', 16) & 3) | 8).toString(16);
    const guestKey = key.join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
    await withCandidateAccount(db, guestKey, (tx) =>
      tx.execute(sql`insert into candidate_accounts.guest_application
        (guest_key, workspace_id, workspace_candidate_id, job_id, granted_at, text_version)
        values (${guestKey}, ${workspaceId}, ${personId}, ${jobId}, now(), 'apply-to-job-v1')`),
    );
  } finally {
    await db.$client.end();
  }
}

/** The synthetic user `email`, named as the mocked tenant names people (the email's local part), so a later sign-in renames nobody. */
export const syntheticUser = async (db: Db, email: string) =>
  (
    await createIdentity(db, { trustedIssuer: 'e2e-seed' }).upsertUserFromIdToken({
      issuer: 'e2e-seed',
      subject: email,
      email,
      emailVerified: true,
      displayName: email.slice(0, email.indexOf('@')),
    })
  ).id;

/**
 * Puts `email` on the operator team with `role` through the ops contract (AIV-P2-198), as an invitation will; a person
 * already on the team from an earlier run stays as they are.
 */
export async function onOperatorTeam(email: string, role: OperatorRole) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    await createOperatorTeam(db, createAudit(db), { configuredOwners: () => new Set([PIA]), now: () => new Date() })
      // A synthetic operator id as the actor: the audit log takes any opaque id.
      .add({ actorId: '0190d4a2-0000-7000-8000-000000000009', email, role, lastDay: null })
      .catch((error: unknown) => {
        if (!(error instanceof OperatorError && error.code === 'already_on_team')) throw error;
      });
  } finally {
    await db.$client.end();
  }
}

export const THEO = 'theo.platform@example.com';

/**
 * Theo Platform, the second Owner, agrees to the newest request waiting for a second person whose words match `what`
 * (AIV-P2-200), in a browser context of his own: the home's "Agree", then the preview's. The list is oldest first, and
 * an attempt that ran out of time leaves its own request there, which a retry must not agree to in place of its own.
 */
export async function secondPersonAgrees(browser: Browser, baseURL: string, what: RegExp | string) {
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    await signIn(page, { email: THEO });
    await page.goto('/ops');
    const escaped = typeof what === 'string' ? what.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&') : what.source;
    await page
      .getByRole('button', { name: new RegExp(`^Agree: .*${escaped}`) })
      .last()
      .click();
    const preview = page.getByRole('dialog', { name: /^Agree: / });
    await preview.getByRole('button', { name: 'Agree', exact: true }).click();
    await expect(preview).toBeHidden();
  } finally {
    await context.close();
  }
}

/** What creating a workspace from the console stored (AIV-P5-056): counts, read in the workspace's own scope. */
export async function createdByOperator(workspaceId: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => {
      const rows = await tx.execute<{ members: number; invitations: number; emails: number; audited: number }>(sql`
        select (select count(*)::int from workspaces.member) as members,
          (select count(*)::int from workspaces.invitation where role = 'admin') as invitations,
          (select count(*)::int from notifications.message where template = 'member-invitation') as emails,
          (select count(*)::int from audit.entry where action = 'workspace.created_by_operator') as audited`);
      return rows[0];
    });
  } finally {
    await db.$client.end();
  }
}
