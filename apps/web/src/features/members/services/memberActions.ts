'use server';

import { featureLock, featureState } from '@/server/features';
import { assertJobOpen } from '@credalent/jobs';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { log } from '@credalent/observability';
import {
  JOB_SCOPED_ROLES,
  invitationState,
  recruits,
  WorkspaceError,
  type Invitation,
  type Role,
  type WorkspaceContext,
} from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import type { FeatureLock } from '@/features/shell/domain/featureLock.ts';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { getJobs } from '@/server/jobs';
import { getEmailPreview, getNotifications, outboundOn, senderFor } from '@/server/notifications';
import { getOAuth } from '@/server/oauth';
import { refusedToNoAccess } from '@/server/noAccess';
import { clock } from '@/server/clock';
import { getAudit } from '@/server/operator';
import { getTeams } from '@/server/teams';
import { getWorkspaces, inActiveWorkspace, workspaceAction } from '@/server/workspace';
import type { RenderedEmail } from '@/features/decision-pack/domain/emailPreview.ts';
import { inviteQuery } from '../domain/accept.ts';
import { addPeopleSchema, type AddPeopleInput, type AddPeopleResult } from '../domain/addPeople.ts';
import {
  initialInviteState,
  possessive,
  parseInviteForm,
  parseManageForm,
  copyAgainSchema,
  handOverSchema,
  inviteOwnerSchema,
  type CopyAgainInput,
  type HandOverInput,
  type InviteOwnerInput,
  type InviteOwnerResult,
  type InviteLink,
  type InviteState,
  type ManageState,
} from '../domain/members.ts';
import { teamEmails } from './loadAddPeople.ts';

// Settings and the team pages under it (AIV-P2-208): read again as a layout, so the list and the roles page follow.
const MEMBERS = '/app/settings';

/** Only the workspace's own jobs may be named: the workspaces module does not know the jobs module's ids. */
const assertOwnJobs = async (ctx: WorkspaceContext, jobIds: string[]) => {
  const known = new Set((await getJobs().listJobs(ctx)).map((j) => j.id));
  // A job that is not the workspace's is treated as no job chosen: the form only offers the workspace's own.
  if (!jobIds.every((id) => known.has(id))) throw new WorkspaceError('jobs_required');
};

/** The jobs and clients an invitation names, as its email says them; null for the whole workspace. */
async function invitationScope(ctx: WorkspaceContext, access: { jobIds: string[]; clientIds: string[] }) {
  const [jobs, clients, t] = [
    await getJobs().listJobs(ctx),
    access.clientIds.length ? await getWorkspaces().listClients(ctx) : [],
    await getTranslations(defaultLocale, defaultTimeZone),
  ];
  return (
    [
      ...jobs.filter((j) => access.jobIds.includes(j.id)).map((j) => j.title),
      ...clients
        .filter((c) => access.clientIds.includes(c.id))
        .map((c) => t('emails.memberInvitation.allOfClient', { client: possessive(c.name) })),
    ].join(', ') || null
  );
}

/**
 * Queues the invitation email (EInvite and ERoles artboards) in the invitation's transaction: from the inviting admin,
 * naming the jobs and clients, with the accept link. Throws when this environment cannot send email, so no invitation
 * is stored without its email.
 */
async function queueInvitationEmail(ctx: WorkspaceContext, invitation: Invitation, token: string): Promise<void> {
  const email = getNotifications();
  if (!email) throw new Error('email is not configured in this environment');
  await email.notifications.queueEmail(
    { tx: ctx.tx, workspaceId: ctx.workspaceId },
    {
      template: 'member-invitation',
      to: invitation.email,
      causedBy: invitation.id,
      sender: await senderFor(ctx),
      data: {
        role: invitation.role,
        scope: await invitationScope(ctx, invitation),
        expiresAt: invitation.expiresAt,
        link: `${email.origin}/invite${inviteQuery(token)}`,
        // The inviter's own words (AIV-P2-209); the key is left out when there are none.
        ...(invitation.words && { words: invitation.words }),
      },
    },
  );
}

/**
 * Removes the member in one transaction (AIV-P2-060): the jobs they own first lose their hiring owner ("Hiring owner:
 * not assigned", their recruiters and admins approve its rubric, ADR-014), so no rubric email goes to them; their
 * ChatGPT and Claude connections are revoked, each audited (AIV-P1-225); the removal's audit entry is the last write.
 */
async function removeMember(ctx: WorkspaceContext, userId: string): Promise<void> {
  await getWorkspaces().authorize(ctx, 'member.invite');
  for (const job of await getJobs().listJobs(ctx))
    if (job.hiringOwnerUserId === userId) await getJobs().changeHiringOwner(ctx, job.id, null);
  // Revoked before removeMember checks membership: its refusal (not a member, the owner) rolls the revocation back
  // with it, so no admin can cut a non-member's grants (tests/integration/src/oauth.test.ts).
  // A grant is the person's, not the workspace's, so it goes even when they belong to another workspace: they connect
  // again from there. Their other workspaces cannot be read inside this one's transaction (ADR-005 point 4).
  const as = { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } } as const;
  for (const grantId of await getOAuth().revokeGrantsOf(userId, ctx))
    await getAudit().record(as, {
      action: 'connector.grant_revoked',
      subject: { type: 'member', id: userId },
      note: 'membership_ended',
      after: { grantId },
    });
  // Their own Microsoft Teams connection to this workspace goes too (AIV-P1-198).
  await getTeams().endTeamsConnection(ctx, userId, 'membership_ended');
  await getWorkspaces().removeMember(ctx, userId);
}

/**
 * SAFETY: the members limit, claimed only for a role that uses a place (the owner, admins and recruiters, ADR-029 point
 * 12, AIV-P2-207): hiring owners and interviewers are free, so they are invited at the limit too.
 */
const placeLock = async (ctx: WorkspaceContext, role: Role) =>
  recruits(role) ? featureLock(ctx, 'core.members') : null;

/** Thrown inside `changeRole`'s transaction to refuse a role change that needs a place at the limit; nothing is written. */
class PlacesFull extends Error {
  readonly lock: FeatureLock;
  constructor(lock: FeatureLock) {
    super('members limit reached');
    this.lock = lock;
  }
}

/**
 * A new link restarts an expired invitation's expiry, so that one takes a place again (AIV-P5-070) when its role uses
 * one; an open one holds its place already. Each list authorises its caller before the limit is asked; an unknown
 * invitation is the reissue's to refuse.
 */
async function reissueLock(ctx: WorkspaceContext, invitationId: string, jobId?: string) {
  const workspaces = getWorkspaces();
  const listed = jobId ? await workspaces.listJobInvitations(ctx, jobId) : await workspaces.listInvitations(ctx);
  const invitation = listed.find((i) => i.id === invitationId);
  return invitation && invitationState(invitation, clock()) !== 'open' ? placeLock(ctx, invitation.role) : null;
}

const logFailure = (area: string, error: unknown) =>
  // The name only: an error's detail can repeat the email typed (AGENTS.md 1.2).
  log.error({ area, 'error.type': error instanceof Error ? error.name : 'unknown' }, 'members change failed');

/**
 * "Invite" (AIV-P1-003): validates the form (AGENTS.md 3.7), then, as an admin of the active workspace (`member.invite`
 * in the module; anyone else gets the 403 page), stores the invitation and queues its email in one transaction. With
 * outbound email off (AIV-P1-205) nothing is queued: the link is returned once for the admin to send themselves. The
 * workspace and the inviter come from the server, never from the form.
 */
export async function inviteMember(_previous: InviteState, form: FormData): Promise<InviteState> {
  const values = {
    email: String(form.get('email') ?? ''),
    name: String(form.get('name') ?? ''),
    title: String(form.get('title') ?? ''),
  };
  const parsed = parseInviteForm(form);
  if ('error' in parsed) return { error: parsed.error, invited: null, values };
  const { input } = parsed;
  let result;
  try {
    const emailed = outboundOn();
    result = await inActiveWorkspace(async (ctx) => {
      await assertOwnJobs(ctx, input.jobIds);
      // AIV-P5-070: `member.invite` first, then the members limit; at it nobody who uses a place is invited and members
      // keep access.
      await getWorkspaces().authorize(ctx, 'member.invite');
      const lock = await placeLock(ctx, input.role);
      if (lock) return lock;
      const { invitation, token } = await getWorkspaces().inviteMember(
        ctx,
        { ...input, name: input.name || null, title: input.title || null },
        emailed ? (sent, sentToken) => queueInvitationEmail(ctx, sent, sentToken) : undefined,
      );
      return { expiresAt: invitation.expiresAt.toISOString(), path: emailed ? null : `/invite${inviteQuery(token)}` };
    });
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    if (error instanceof WorkspaceError && error.code === 'jobs_required')
      return { error: 'jobsRequired', invited: null, values };
    logFailure('members-invite', error);
    return { error: 'failed', invited: null, values };
  }
  if (!result) redirect(NO_ACCESS);
  if ('feature' in result.value) return { ...result.value, invited: null, values };
  revalidatePath(MEMBERS);
  return { ...initialInviteState, invited: { email: input.email, ...result.value } };
}

const inviteOwner = workspaceAction(
  'job.invite',
  async (ctx, input): Promise<InviteOwnerResult> => {
    // Row-level security hides another workspace's job, so a job read here is this workspace's.
    const job = await getJobs().getJob(ctx, input.jobId);
    if (!job) return { ok: false };
    // Nobody is invited to a closed job (AIV-P1-478).
    assertJobOpen(job);
    // No members limit here (AIV-P2-207): the schema allows only hiring owners and interviewers, who use no place.
    const emailed = outboundOn();
    const { invitation, token } = await getWorkspaces().inviteToJob(
      ctx,
      input,
      emailed ? (sent, sentToken) => queueInvitationEmail(ctx, sent, sentToken) : undefined,
    );
    const link = { email: invitation.email, expiresAt: invitation.expiresAt.toISOString() };
    return { ok: true, link: emailed ? null : { ...link, path: `/invite${inviteQuery(token)}` } };
  },
  { input: inviteOwnerSchema },
);

const copyAgain = workspaceAction(
  'job.invite',
  async (ctx, { jobId, invitationId }): Promise<InviteOwnerResult> => {
    const lock = await reissueLock(ctx, invitationId, jobId);
    if (lock) return { ok: false, ...lock };
    const { invitation, token } = await getWorkspaces().reissueInvitationLink(ctx, invitationId, jobId);
    const expiresAt = invitation.expiresAt.toISOString();
    return { ok: true, link: { email: invitation.email, expiresAt, path: `/invite${inviteQuery(token)}` } };
  },
  { input: copyAgainSchema },
);

/** Errors leave the transaction first, so a failed email rolls its invitation back; the dialog says nothing changed. */
const answered = async (area: string, run: () => Promise<InviteOwnerResult>) => {
  let result: InviteOwnerResult;
  try {
    result = await run();
  } catch (error) {
    unstable_rethrow(error);
    logFailure(area, error);
    return { ok: false } as const;
  }
  // Every job's header: the input is not read here, so a malformed call cannot reach this line with it.
  revalidatePath('/app/jobs', 'layout');
  revalidatePath(MEMBERS, 'layout');
  return result;
};

/**
 * "Invite a hiring owner" from Add a job and the job header (AIV-P1-280): admins and recruiters (`job.invite`;
 * anyone else gets the 403 page), for a job of the workspace. The invitation names that job only, with the email queued
 * in its transaction, or, with outbound email off, the single-use link returned once. Audited with the reason.
 */
export async function inviteToJob(input: InviteOwnerInput): Promise<InviteOwnerResult> {
  return answered('members-invite-owner', () => inviteOwner(input));
}

/** "Copy the link again" in the job header (AIV-P1-280): a new single-use link, the old one stops working. */
export async function copyInviteLinkAgain(input: CopyAgainInput): Promise<InviteOwnerResult> {
  return answered('members-copy-again', () => copyAgain(input));
}

/**
 * A change to one row of the members list, as an admin of the active workspace: change a member's role or jobs, remove
 * them, take an invitation back, or send it again (a new link, emailed, or returned once where email is off). Each is authorised and
 * audited in the module; anyone else gets the 403 page.
 */
export async function manageMember(previous: ManageState, form: FormData): Promise<ManageState> {
  const failed: ManageState = { error: 'failed', done: previous.done, link: null };
  let link: InviteLink | null = null;
  const input = parseManageForm(form);
  if (!input) return failed;
  let result;
  try {
    const workspaces = getWorkspaces();
    result = await inActiveWorkspace(async (ctx) => {
      if (input.intent === 'role') {
        await workspaces.authorize(ctx, 'member.invite');
        return { workspaceId: ctx.workspaceId, actorUserId: ctx.userId };
      }
      if (input.intent === 'jobs') {
        await assertOwnJobs(ctx, input.jobIds);
        await workspaces.changeJobAccess(ctx, input.userId, input);
      } else if (input.intent === 'remove') await removeMember(ctx, input.userId);
      else if (input.intent === 'reissue') {
        const lock = await reissueLock(ctx, input.invitationId);
        if (lock) return lock;
        const { invitation, token } = await workspaces.reissueInvitationLink(ctx, input.invitationId);
        // "Send again" (AIV-P2-208): where email goes out, the new link is emailed in this transaction, for an
        // invitation first sent by email or by link; where it does not, the link is shown once to copy.
        // shortcut: the module marks a reissued invitation `link` even when it is emailed again; nothing reads the
        // channel on the team list. Keep the channel in `reissueInvitationLink` when a screen needs it.
        if (outboundOn()) await queueInvitationEmail(ctx, invitation, token);
        else {
          const expiresAt = invitation.expiresAt.toISOString();
          link = { email: invitation.email, expiresAt, path: `/invite${inviteQuery(token)}` };
        }
      } else await workspaces.revokeInvitation(ctx, input.invitationId);
      return null;
    });
    // changeRole opens its own transaction (it locks the members and re-checks the admin), so it runs after the
    // authorised context has closed, never holding a second connection inside it.
    // shortcut: a suspension landing between the two is not re-checked; give changeRole a ctx form when it next changes.
    // shortcut: nor is the Teams connection's end in changeRole's transaction: should it fail, the admin sees "failed", and
    // changing the role again ends it.
    if (result?.value && 'actorUserId' in result.value && input.intent === 'role') {
      const { userId, role } = input;
      // AIV-P2-207: a hiring owner or interviewer who becomes an admin or recruiter takes a place, claimed in the
      // change's own transaction; at the limit the role stays.
      await workspaces.changeRole({ ...result.value, targetUserId: userId, role }, async (ctx) => {
        const lock = await placeLock(ctx, role);
        if (lock) throw new PlacesFull(lock);
      });
      // Who no longer schedules interviews keeps no Microsoft Teams access here (AIV-P1-198), only once the change stands.
      if (JOB_SCOPED_ROLES.includes(role))
        await inActiveWorkspace((ctx) => getTeams().endTeamsConnection(ctx, userId, 'role_changed'));
    }
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    if (error instanceof PlacesFull) return { ...error.lock, done: previous.done, link: null };
    if (error instanceof WorkspaceError && (error.code === 'last_admin' || error.code === 'undo_open'))
      return { error: error.code === 'last_admin' ? 'lastAdmin' : 'undoOpen', done: previous.done, link: null };
    // The owner's role and membership never change here (ADR-029 point 10): the 403 page, as for any refusal.
    if (error instanceof WorkspaceError && error.code === 'forbidden') redirect(NO_ACCESS);
    logFailure('members-manage', error);
    return failed;
  }
  if (!result) redirect(NO_ACCESS);
  if (result.value && 'feature' in result.value) return { ...result.value, done: previous.done, link: null };
  revalidatePath(MEMBERS, 'layout');
  return { error: null, done: previous.done + 1, link };
}

const handOver = workspaceAction(
  'owner.hand_over_answer',
  async (ctx, input: HandOverInput) => {
    const workspaces = getWorkspaces();
    // Each use case authorises again: asking is the owner's alone, and the others are for the person the request names.
    if (input.intent === 'ask') await workspaces.askHandOver(ctx, input.userId);
    else if (input.intent === 'end') await workspaces.endHandOver(ctx);
    else if (input.intent === 'accept') await workspaces.acceptHandOver(ctx);
    else await workspaces.undoHandOver(ctx);
    return true;
  },
  { input: handOverSchema },
);

/**
 * "Hand over the workspace" (AIV-P2-206): the owner asks an admin or takes the request back; the asked admin says yes or
 * no; the old owner undoes it within 7 days, or gives the undo up. Anyone else gets the 403 page, and each step is audited in the module.
 */
export async function handOverWorkspace(input: HandOverInput): Promise<{ ok: boolean }> {
  try {
    await handOver(input);
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    logFailure('members-hand-over', error);
    return { ok: false };
  }
  revalidatePath(MEMBERS, 'layout');
  return { ok: true };
}

// "Add people" (AIV-P2-209, R-TeamInvite): one or several addresses with one role, the jobs and a few words.

type AddRefusal = Extract<AddPeopleResult, { ok: false }>;

/** Thrown inside the batch's transaction to refuse it before anything is stored; the action answers `answer`. */
class AddRefused extends Error {
  readonly answer: AddRefusal;
  constructor(answer: AddRefusal) {
    super('add people refused');
    this.answer = answer;
  }
}

/**
 * What stops a new send before anything is stored: an address of someone already an active member, then the places.
 * SAFETY: the limit is claimed once for the whole batch and only for a role that uses a place (ADR-029 point 12): with
 * fewer places left than addresses nobody is invited; hiring owners and interviewers are free at the limit too.
 */
async function assertRoomFor(ctx: WorkspaceContext, { emails, role }: Pick<AddPeopleInput, 'emails' | 'role'>) {
  const team = new Set(await teamEmails(ctx));
  const onTeam = emails.filter((email) => team.has(email));
  if (onTeam.length > 0) throw new AddRefused({ ok: false, error: 'onTeam', onTeam });
  if (!recruits(role)) return;
  const { lock, used, limit } = await featureState(ctx, 'core.members', { claim: true });
  if (lock) throw new AddRefused({ ok: false, ...lock });
  if (typeof limit === 'number' && used !== undefined && used + emails.length > limit)
    throw new AddRefused({ ok: false, error: 'quota_reached', feature: 'core.members' });
}

/**
 * "Send N invitations" (AIV-P2-209), only from the person's confirm in the preview. Validates the input (AGENTS.md
 * 3.7), then, as the owner or an admin of the active workspace (`member.invite`; anyone else gets the 403 page), in one
 * transaction: every invitation, its email where email leaves, and one audit entry each, or none of them. A job of
 * another workspace, an address already in the team and too few places each refuse the whole send. With outbound email
 * off each single-use link is returned once to copy. A second send with the same key makes and sends nothing.
 */
export async function addPeople(raw: AddPeopleInput): Promise<AddPeopleResult> {
  const parsed = addPeopleSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues.some((i) => i.path[0] === 'jobIds') ? 'jobsRequired' : 'input' };
  const { words, ...input } = parsed.data;
  const emailed = outboundOn();
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      await getWorkspaces().authorize(ctx, 'member.invite');
      // SAFETY: only the workspace's own jobs are named; another workspace's job stores nothing.
      await assertOwnJobs(ctx, input.jobIds);
      return getWorkspaces().inviteMembers(
        ctx,
        { ...input, title: null, words: words || null },
        // shortcut: each email reads the sender and the jobs again (at most 20 a send); read them once per send if
        // the limit of addresses ever grows.
        emailed ? (sent, token) => queueInvitationEmail(ctx, sent, token) : undefined,
        () => assertRoomFor(ctx, input),
      );
    });
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    if (error instanceof AddRefused) return error.answer;
    if (error instanceof WorkspaceError && error.code === 'jobs_required') return { ok: false, error: 'jobsRequired' };
    logFailure('members-add', error);
    return { ok: false, error: 'failed' };
  }
  if (!result) redirect(NO_ACCESS);
  revalidatePath(MEMBERS, 'layout');
  return {
    ok: true,
    again: result.value.every(({ token }) => token === null),
    people: result.value.map(({ invitation, token }) => ({
      email: invitation.email,
      expiresAt: invitation.expiresAt.toISOString(),
      path: !emailed && token ? `/invite${inviteQuery(token)}` : null,
    })),
  };
}

/**
 * "See the email" (AIV-P2-209): the invitation email as the first person would get it, from the same template, with
 * the inviter, the role, the jobs and the words. Rendered only: nothing is stored, queued or signed, and its link opens
 * nothing. Null where no email leaves, or when it cannot be rendered. The owner and admins only.
 */
export async function previewInvitationEmail(raw: AddPeopleInput): Promise<RenderedEmail | null> {
  const parsed = addPeopleSchema.safeParse(raw);
  const preview = outboundOn() ? getEmailPreview() : null;
  if (!parsed.success || !preview) return null;
  const { role, jobIds, clientIds, words } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      await getWorkspaces().authorize(ctx, 'member.invite');
      await assertOwnJobs(ctx, jobIds);
      const { invitationDays } = await getWorkspaces().getSettings(ctx);
      return preview.previewEmail(
        { tx: ctx.tx, workspaceId: ctx.workspaceId },
        'member-invitation',
        {
          role,
          scope: await invitationScope(ctx, { jobIds, clientIds }),
          expiresAt: new Date(clock().getTime() + invitationDays * 86_400_000),
          link: `${preview.origin}/invite`,
          ...(words && { words }),
        },
        await senderFor(ctx),
      );
    });
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    logFailure('members-add-preview', error);
    return null;
  }
  if (!result) redirect(NO_ACCESS);
  return result.value;
}
