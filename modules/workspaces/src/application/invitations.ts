import { createHash, randomBytes } from 'node:crypto';
import { trialEnded } from '../domain/trial.ts';
import {
  assertAccessFitsRole,
  INVITATION_WORDS_MAX,
  INVITATIONS_MAX,
  invitationExpiry,
  invitationState,
  invitesGuestOf,
  invitesOwnerOf,
  type Invitation,
  type InvitationState,
} from '../domain/invitation.ts';
import {
  ForbiddenError,
  isAdmin,
  JOB_SCOPED_ROLES,
  recruits,
  WorkspacePausedError,
  type Action,
  type JobResource,
} from '../domain/permissions.ts';
import {
  grantReach,
  LEADER_ADDS,
  mayHold,
  reachCovers,
  recruiterReach,
  type Reach,
  type WorkKind,
} from '../domain/groups.ts';
import { withDefaults } from '../domain/settings.ts';
import {
  assertCanChangeRole,
  assertMayManage,
  onTeam,
  WorkspaceError,
  type JobGrant,
  type Role,
} from '../domain/workspace.ts';
import type { GrantJobAccessInput } from './clients.ts';
import { memberReach, type WorkspaceContext } from './context.ts';
import { assertLeads, leaveGroups } from './groups.ts';
import { assertUndoKept, endOwnerChange, endRequestTo } from './handOver.ts';
import type { WorkspaceStore } from './workspaces.ts';

/** Job ids are opaque jobs-module ids; the caller checks them against the jobs the workspace has. */
export type JobAccess = { jobIds: string[]; clientIds: string[] };
export type InviteMemberInput = JobAccess & {
  email: string;
  role: Role;
  title: string | null;
  name?: string | null;
  /** The inviter's own words to the invitee (AIV-P2-209). */
  words?: string | null;
  /** The group they join as they accept (AIV-P2-216). */
  groupId?: string | null;
};
/**
 * "Add people" (AIV-P2-209): one role and one set of jobs for up to `INVITATIONS_MAX` addresses, with the inviter's
 * words. `requestKey` is made when the form opens: a second send with it makes nothing. `name` is for a send of one
 * person (a row of a list, AIV-P2-211).
 */
export type InviteMembersInput = Omit<InviteMemberInput, 'email'> & { emails: string[]; requestKey: string };
/**
 * "Invite a hiring owner" for one job (AIV-P1-280), or a guest interviewer for it (AIV-P1-281); `reason` is the
 * inviter's, kept as the audit note.
 */
export type InviteToJobInput = {
  jobId: string;
  role: 'hiring_owner' | 'interviewer';
  email: string;
  name: string;
  reason: string;
};

/** What the accept page shows about a link: the invitation, its workspace's name and whether it is still open. */
export type InvitationView = { invitation: Invitation; workspaceName: string; state: InvitationState };

export type InvitationPorts<Tx> = {
  storeFor(tx: Tx): WorkspaceStore;
  /** Runs `work` in the workspace's scoped transaction, with no member check: the invitee is not a member yet. */
  inWorkspace<T>(workspaceId: string, work: (store: WorkspaceStore, tx: Tx) => Promise<T>): Promise<T>;
  newId(): string;
  now(): Date;
  authorize(ctx: WorkspaceContext<Tx>, action: Action, resource?: JobResource): Promise<void>;
  grantJobAccess(ctx: WorkspaceContext<Tx>, input: GrantJobAccessInput): Promise<void>;
  revokeJobAccess(ctx: WorkspaceContext<Tx>, grantId: string): Promise<void>;
  /**
   * Throws `JobClosedError` for a closed job (the jobs contract's `assertJobOpen`, AIV-P1-517). The app supplies it:
   * this module cannot read jobs. Without it, "Copy the link again" on a job is refused rather than left unchecked.
   */
  jobOpen?(ctx: WorkspaceContext<Tx>, jobId: string): Promise<void>;
  /**
   * The jobs the caller can see (the jobs contract's `listJobs`), asked for a recruiter in a group, whose jobs this
   * module cannot tell from a job id alone (ADR-029 point 11). Without it they are refused.
   */
  visibleJobs?(ctx: WorkspaceContext<Tx>): Promise<JobResource[]>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only this hash of a link's token is stored, so a database read never yields a working link. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * `<workspace id>.<32 random bytes>`: the workspace id lets the link be read inside that workspace's scoped
 * transaction, under its row-level security, with no bypass role (ADR-005).
 */
export const newToken = (workspaceId: string) => `${workspaceId}.${randomBytes(32).toString('base64url')}`;

const workspaceOf = (token: string) => {
  const workspaceId = token.split('.', 1)[0] ?? '';
  return UUID.test(workspaceId) ? workspaceId : null;
};

const unique = (ids: string[]) => [...new Set(ids)];
// The shape only; the caller's form says what is wrong with an address, this refuses the batch.
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Every active member's role and the jobs they reach; null for one who sees every job.
 * shortcut: one read of choices per recruiter who is in a group; read them together past a few dozen such recruiters.
 */
const activeReaches = async (store: WorkspaceStore, workspaceId: string) => {
  const grants = Map.groupBy(await store.listGrants(workspaceId), (g) => g.userId);
  const groups = await store.listGroups(workspaceId);
  const reaches = new Map<string, { role: Role; reach: Reach | null }>();
  for (const m of await store.listMembers(workspaceId)) {
    // SAFETY: a paused person is given no work (AIV-P2-212).
    if (m.status !== 'active') continue;
    const mine = groups.filter((g) => g.memberUserIds.includes(m.userId));
    reaches.set(m.userId, {
      role: m.role,
      reach: JOB_SCOPED_ROLES.includes(m.role)
        ? grantReach(grants.get(m.userId) ?? [])
        : m.role === 'recruiter' && mine.length > 0
          ? recruiterReach(mine, await store.listJobChoices(workspaceId, m.userId))
          : null,
    });
  }
  return reaches;
};

/**
 * Who may interview on a job, for every job at once: an active owner, admin or recruiter, unless a group narrows the
 * recruiter away from it or to looking only (ADR-029 point 11), and a hiring owner or interviewer granted the job or
 * its client. The one copy of this rule for a member's request; `canInterviewAsSystem` asks the same of one person.
 */
const mayInterview = async (store: WorkspaceStore, workspaceId: string) => {
  const reaches = await activeReaches(store, workspaceId);
  return (userId: string, job: JobResource) => {
    const found = reaches.get(userId);
    if (!found) return false;
    const { reach } = found;
    return reach === null || (reachCovers(reach, job) && !reach.lookJobIds.includes(job.jobId));
  };
};

/**
 * The jobs and clients a person is given with `role`: each once, fitting the role (`jobs_required`, `jobs_not_allowed`),
 * every client the workspace's own and not archived (`client_not_found`).
 */
export async function checkedAccess(
  store: WorkspaceStore,
  workspaceId: string,
  role: Role,
  { jobIds, clientIds }: JobAccess,
): Promise<JobAccess> {
  const access = { jobIds: unique(jobIds), clientIds: unique(clientIds) };
  assertAccessFitsRole(role, access);
  for (const clientId of access.clientIds) {
    const client = await store.findClient(workspaceId, clientId);
    if (!client || client.archivedAt) throw new WorkspaceError('client_not_found');
  }
  return access;
}

/** Makes the person an active member with their role and job grants, each grant audited; how many they were given. */
export async function admit(
  store: WorkspaceStore,
  workspaceId: string,
  { userId, role, title, jobIds, clientIds }: JobAccess & { userId: string; role: Role; title: string | null },
  grantedBy: string,
  newId: () => string,
): Promise<number> {
  await store.activateMember({ workspaceId, userId, role, title });
  const targets = [
    ...jobIds.map((jobId) => ({ jobId, clientId: null })),
    ...clientIds.map((clientId) => ({ jobId: null, clientId })),
  ];
  for (const target of targets) {
    const grant = await store.insertGrant(workspaceId, { id: newId(), userId, ...target, grantedBy });
    if (grant)
      await store.audit(workspaceId, grantedBy, {
        action: 'job_access.granted',
        subject: { type: 'member', id: userId },
        after: { grantId: grant.id, jobId: grant.jobId, clientId: grant.clientId },
      });
  }
  return targets.length;
}

/**
 * Ends the requests to join that still wait (AIV-P2-218), each audited: all when asking is turned off; only `userId`'s
 * when they join another way or are removed, so an old request never lets a removed person back in.
 */
export async function endJoinRequests(
  store: WorkspaceStore,
  workspaceId: string,
  actorUserId: string,
  at: Date,
  userId?: string,
): Promise<void> {
  for (const ended of await store.endJoinRequests(workspaceId, actorUserId, at, userId))
    await store.audit(workspaceId, actorUserId, {
      action: 'join_request.ended',
      subject: { type: 'join_request', id: ended.id },
      after: { userId: ended.userId },
    });
}

/** Invitations, membership changes and job access (AIV-P1-003, ADR-009). Every write is audited last. */
export function invitationsUseCases<Tx>(ports: InvitationPorts<Tx>) {
  const { storeFor, inWorkspace, newId, now, authorize } = ports;

  /** SAFETY: a recruiter in a group acts on a job's invitations only for a job they see, and write on (AIV-P2-215). */
  const reachesJob = async (ctx: WorkspaceContext<Tx>, jobId: string, writes: boolean) => {
    if (!ctx.reach) return;
    if (writes && ctx.reach.lookJobIds.includes(jobId)) throw new ForbiddenError();
    if (!(await ports.visibleJobs?.(ctx))?.some((job) => job.jobId === jobId)) throw new ForbiddenError();
  };

  /**
   * SAFETY: who may invite these people. The owner and admins: anyone, into a group of the workspace or none. A group's
   * leader (AIV-P2-216): recruiters and interviewers, into the group they lead, an interviewer only for jobs that group
   * holds. Mutation-checked in groups.test.ts.
   */
  const assertMayInvite = async (ctx: WorkspaceContext<Tx>, input: Omit<InviteMemberInput, 'email' | 'title'>) => {
    const store = storeFor(ctx.tx);
    if (isAdmin(ctx.role)) {
      await authorize(ctx, 'member.invite');
      if (input.groupId && !(await store.listGroups(ctx.workspaceId)).some((g) => g.id === input.groupId))
        throw new WorkspaceError('group_not_found');
      return;
    }
    await authorize(ctx, 'group.lead');
    if (!input.groupId || !LEADER_ADDS.includes(input.role)) throw new ForbiddenError();
    const group = await assertLeads(store, ctx, input.groupId);
    if (!input.clientIds.every((id) => group.clientIds.includes(id))) throw new ForbiddenError();
    if (input.jobIds.length === 0) return;
    // A job an admin hid from this leader is not among the ones they see; one they only look at is not theirs to give.
    const jobs = ((await ports.visibleJobs?.(ctx)) ?? []).filter(
      (job) =>
        !ctx.reach?.lookJobIds.includes(job.jobId) &&
        (group.jobIds.includes(job.jobId) || (!!job.clientId && group.clientIds.includes(job.clientId))),
    );
    const inGroup = (id: string) => jobs.some((job) => job.jobId === id);
    if (!input.jobIds.every(inGroup)) throw new ForbiddenError();
  };

  type Alongside = (invitation: Invitation, token: string) => Promise<void>;

  /** Stores an invitation the caller has authorised and runs `alongside` (its email); `record` then audits it. */
  async function place(
    ctx: WorkspaceContext<Tx>,
    input: InviteMemberInput,
    alongside?: Alongside,
    requestKey?: string,
  ): Promise<{ invitation: Invitation; token: string }> {
    // SAFETY: nobody is invited as the owner (ADR-029 point 10); `invitation_role_check` refuses it too.
    if (input.role === 'owner') throw new ForbiddenError();
    const store = storeFor(ctx.tx);
    const access = await checkedAccess(store, ctx.workspaceId, input.role, input);
    const token = newToken(ctx.workspaceId);
    const invitation = await store.insertInvitation(ctx.workspaceId, {
      id: newId(),
      email: input.email.trim().toLowerCase(),
      name: input.name?.trim() || null,
      role: input.role,
      title: input.title?.trim() || null,
      ...access,
      groupId: input.groupId ?? null,
      channel: alongside ? 'email' : 'link',
      words: input.words?.trim() || null,
      ...(requestKey && { requestKey }),
      invitedBy: ctx.userId,
      expiresAt: invitationExpiry(now(), withDefaults(await store.readSettings(ctx.workspaceId)).invitationDays),
      tokenHash: hashToken(token),
    });
    // The invitation email, queued in this transaction: no invitation without its email, nor an email without it.
    await alongside?.(invitation, token);
    return { invitation, token };
  }

  /** The invitation's audit entry: its role and how many jobs, never the address or the inviter's words. */
  const record = (ctx: WorkspaceContext<Tx>, invitation: Invitation, owner?: { jobId: string; note: string }) =>
    storeFor(ctx.tx).audit(ctx.workspaceId, ctx.userId, {
      action: 'member.invited',
      subject: { type: 'invitation', id: invitation.id },
      ...(owner && { note: owner.note }),
      after: {
        role: invitation.role,
        channel: invitation.channel,
        jobs: invitation.jobIds.length,
        clients: invitation.clientIds.length,
        ...(invitation.groupId && { groupId: invitation.groupId }),
        ...(owner && { jobId: owner.jobId }),
      },
    });

  /** Stores an invitation the caller has authorised, runs `alongside` (its email), then audits it last. */
  async function invite(
    ctx: WorkspaceContext<Tx>,
    input: InviteMemberInput,
    alongside?: Alongside,
    owner?: { jobId: string; note: string },
  ): Promise<{ invitation: Invitation; token: string }> {
    const made = await place(ctx, input, alongside);
    await record(ctx, made.invitation, owner);
    return made;
  }

  return {
    /** Refuses whoever `inviteMembers` refuses, writing nothing: for the preview of the invitation's email. */
    assertMayInvite,

    /**
     * Admins. Stores the invitation with the hash of a new token, valid for the workspace's `invitationDays` (default 7), and runs `alongside` with the token
     * (the caller queues the invitation email there) before the audit write. Without `alongside` the admin sends the
     * link themselves: channel `link` (AIV-P1-205). Throws `jobs_required`, `jobs_not_allowed` or `client_not_found`.
     */
    async inviteMember(
      ctx: WorkspaceContext<Tx>,
      input: InviteMemberInput,
      alongside?: (invitation: Invitation, token: string) => Promise<void>,
    ): Promise<{ invitation: Invitation; token: string }> {
      await authorize(ctx, 'member.invite');
      return invite(ctx, input, alongside);
    },

    /**
     * Admins, and a group's leader into that group (AIV-P2-216), "Add people" (AIV-P2-209): one invitation per address, all in the caller's transaction, so a failure of
     * any (its email included) stores none. `alongside` runs for each (the caller queues its email there); the audit
     * entries, one per invitation, are written after every invitation and email. `fresh` runs once the send is known
     * to be new, before anything is stored: the caller's own refusals (someone already on the team, the places).
     * A second send with the same `requestKey` stores and sends nothing, runs neither callback, and answers the first
     * send's invitations with no token: a link is shown once. Throws `invitations_invalid` for no address, more than
     * `INVITATIONS_MAX`, one that is not whole or is written twice, or words over `INVITATION_WORDS_MAX`; and what
     * `inviteMember` throws.
     */
    async inviteMembers(
      ctx: WorkspaceContext<Tx>,
      { emails: typed, requestKey, ...input }: InviteMembersInput,
      alongside?: Alongside,
      fresh?: () => Promise<void>,
    ): Promise<{ invitation: Invitation; token: string | null }[]> {
      // SAFETY: checked before the key is read: whoever may not add people learns nothing from a replay.
      await assertMayInvite(ctx, input);
      const emails = typed.map((email) => email.trim().toLowerCase());
      if (
        emails.length === 0 ||
        emails.length > INVITATIONS_MAX ||
        new Set(emails).size !== emails.length ||
        !emails.every((email) => EMAIL.test(email)) ||
        (input.words?.trim().length ?? 0) > INVITATION_WORDS_MAX ||
        !UUID.test(requestKey)
      )
        throw new WorkspaceError('invitations_invalid');
      const sent = await storeFor(ctx.tx).claimInvitationRequest(ctx.workspaceId, requestKey);
      if (sent.length > 0) {
        // SAFETY: a leader is answered with their own send only, never a colleague's.
        if (!isAdmin(ctx.role) && sent.some((i) => i.invitedBy !== ctx.userId)) throw new ForbiddenError();
        return sent.map((invitation) => ({ invitation, token: null }));
      }
      if (!isAdmin(ctx.role)) {
        // SAFETY: a leader replaced or removed since the check above invites nobody. The members before the places
        // (`fresh`), as `changeRole` takes them.
        await storeFor(ctx.tx).lockMembers(ctx.workspaceId);
        await assertMayInvite(ctx, input);
      }
      await fresh?.();
      const made = [];
      for (const email of emails) made.push(await place(ctx, { ...input, email }, alongside, requestKey));
      for (const { invitation } of made) await record(ctx, invitation);
      return made;
    },

    /**
     * Admins and recruiters: `inviteMember` for one job's hiring owner (AIV-P1-280) or a guest interviewer (AIV-P1-281,
     * the owner's option (b): a job-scoped member who signs in), granted that job only. The caller checks the job is the
     * workspace's. Audited with the job id and the inviter's reason as the note.
     */
    async inviteToJob(
      ctx: WorkspaceContext<Tx>,
      { jobId, role, email, name, reason }: InviteToJobInput,
      alongside?: (invitation: Invitation, token: string) => Promise<void>,
    ): Promise<{ invitation: Invitation; token: string }> {
      await authorize(ctx, 'job.invite');
      await reachesJob(ctx, jobId, true);
      // An admin or recruiter role with a job is refused by assertAccessFitsRole (`jobs_not_allowed`) and the database.
      const input = { email, name, role, title: null, jobIds: [jobId], clientIds: [] };
      return invite(ctx, input, alongside, { jobId, note: reason });
    },

    /**
     * Admins and recruiters (AIV-P1-280): the open invitations for this job's hiring owner (`invitesOwnerOf`), newest
     * first, expired ones included, for the job header.
     */
    async listJobInvitations(ctx: WorkspaceContext<Tx>, jobId: string): Promise<Invitation[]> {
      await authorize(ctx, 'job_access.view');
      await reachesJob(ctx, jobId, false);
      return (await storeFor(ctx.tx).listInvitations(ctx.workspaceId)).filter((i) => invitesOwnerOf(i, jobId));
    },

    /**
     * Admins (AIV-P2-213): whether an active member may be given a piece of a leaving person's work, for every member
     * and job at once (`mayHold`).
     */
    async whoMayHold(ctx: WorkspaceContext<Tx>) {
      await authorize(ctx, 'member.invite');
      const reaches = await activeReaches(storeFor(ctx.tx), ctx.workspaceId);
      return (userId: string, kind: WorkKind, job: JobResource | null) => {
        const found = reaches.get(userId);
        return !!found && mayHold(kind, found.role, found.reach, job);
      };
    },

    /** Admins (AIV-P2-212): one person on the team, active or paused, and since when; null for anyone else. */
    async getTeamMember(ctx: WorkspaceContext<Tx>, userId: string) {
      await authorize(ctx, 'member.invite');
      const found = await storeFor(ctx.tx).findMemberSince(ctx.workspaceId, userId);
      return found && onTeam(found) ? found : null;
    },

    /**
     * Admins (AIV-P2-212): holds the members until commit and throws unless the caller may change this person
     * (`assertMayManage`). First in a hand-over or a sign-out, so nothing is read or written for a refused one.
     */
    async holdPerson(ctx: WorkspaceContext<Tx>, userId: string): Promise<void> {
      await authorize(ctx, 'member.invite');
      assertMayManage(await storeFor(ctx.tx).lockMembers(ctx.workspaceId), ctx.userId, userId);
    },

    /** Admins and recruiters: whether a member may interview on a job, for the slot rules and the schedule lists. */
    async whoMayInterview(ctx: WorkspaceContext<Tx>): Promise<(userId: string, job: JobResource) => boolean> {
      await authorize(ctx, 'job_access.view');
      return mayInterview(storeFor(ctx.tx), ctx.workspaceId);
    },

    /**
     * Admins and recruiters (AIV-P1-486): who can be put on a round of `job`: its active members who may interview on it
     * (admins and recruiters, and hiring owners and interviewers granted the job or its client), and the guest
     * interviewers invited to it who have not accepted yet and whose invitation is still open. Newest guest first.
     */
    async listJobInterviewers(ctx: WorkspaceContext<Tx>, job: JobResource) {
      // The job is named: a recruiter in a group is refused one outside their reach.
      await authorize(ctx, 'job_access.view', job);
      const store = storeFor(ctx.tx);
      const may = await mayInterview(store, ctx.workspaceId);
      const members = (await store.listMembers(ctx.workspaceId)).filter((m) => may(m.userId, job));
      const at = now();
      const guests = (await store.listInvitations(ctx.workspaceId)).filter(
        (i) => invitesGuestOf(i, job.jobId) && invitationState(i, at) === 'open',
      );
      return { members, guests };
    },

    /**
     * Admins (AIV-P1-205). A new link for an invitation neither accepted nor revoked: the stored hash is replaced in one
     * guarded update, so the old link opens nothing, the expiry restarts under `invitationDays` and the channel becomes
     * `email` when `alongside` is given ("Send again", AIV-P2-208: the caller queues the email there, before the audit
     * write), else `link` (the link is now the admin's to send). Audited last; the new token is returned once. Throws `invitation_invalid` for an unknown, accepted or revoked invitation, or one of
     * another workspace. With `jobId`, "Copy the link again" in the job header (AIV-P1-280): admins and recruiters, for
     * that job's hiring-owner invitation only (`invitesOwnerOf`).
     */
    async reissueInvitationLink(
      ctx: WorkspaceContext<Tx>,
      invitationId: string,
      jobId?: string,
      alongside?: Alongside,
    ): Promise<{ invitation: Invitation; token: string }> {
      const store = storeFor(ctx.tx);
      if (jobId === undefined) await authorize(ctx, 'member.invite');
      else {
        await authorize(ctx, 'job.invite');
        await reachesJob(ctx, jobId, true);
        const open = await store.listInvitations(ctx.workspaceId);
        if (!open.some((i) => i.id === invitationId && invitesOwnerOf(i, jobId)))
          throw new WorkspaceError('invitation_invalid');
        // A closed job gives nobody new access (AIV-P1-517): its owner link is not made again until it reopens.
        if (!ports.jobOpen) throw new Error('The job check is not wired in this app');
        await ports.jobOpen(ctx, jobId);
      }
      const token = newToken(ctx.workspaceId);
      const expiresAt = invitationExpiry(now(), withDefaults(await store.readSettings(ctx.workspaceId)).invitationDays);
      const invitation = await store.replaceInvitationToken(
        ctx.workspaceId,
        invitationId,
        hashToken(token),
        expiresAt,
        alongside ? 'email' : 'link',
      );
      if (!invitation) throw new WorkspaceError('invitation_invalid');
      // The email with the new link, queued in this transaction and before the audit entry, which stays last.
      await alongside?.(invitation, token);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'invitation.link_reissued',
        subject: { type: 'invitation', id: invitationId },
        after: { expiresAt: expiresAt.toISOString() },
      });
      return { invitation, token };
    },

    /** The places of the running trial an operator started (AIV-P5-056); null otherwise. Authorises nothing. */
    async trialSeatLimit(ctx: Pick<WorkspaceContext<Tx>, 'tx' | 'workspaceId'>): Promise<number | null> {
      const found = await storeFor(ctx.tx).findWorkspace(ctx.workspaceId);
      if (!found?.trialSeats || !found.trialEndsOn || trialEnded(found.trialEndsOn, now())) return null;
      return found.trialSeats;
    },

    /**
     * Places taken, for the members limit (AIV-P5-070, ADR-029 point 12): the owner, admins and recruiters on the team,
     * paused ones included (AIV-P2-212), and the open invitations to those roles. Hiring owners and interviewers are free. A count only, so it authorises
     * nothing: the caller has authorised the invitation it is about to make.
     */
    async seatsUsed(ctx: Pick<WorkspaceContext<Tx>, 'tx' | 'workspaceId'>): Promise<number> {
      const store = storeFor(ctx.tx);
      const at = now();
      const members = await store.listMembers(ctx.workspaceId);
      const invitations = await store.listInvitations(ctx.workspaceId);
      // shortcut: inviting an address that already holds an open invitation is refused at the limit though it adds no
      // seat; compare addresses if admins hit it.
      return (
        members.filter((m) => onTeam(m) && recruits(m.role)).length +
        invitations.filter((i) => recruits(i.role) && invitationState(i, at) === 'open').length
      );
    },

    /** Admins. Invitations neither accepted nor revoked, newest first; expired ones included. */
    async listInvitations(ctx: WorkspaceContext<Tx>): Promise<Invitation[]> {
      await authorize(ctx, 'member.invite');
      return storeFor(ctx.tx).listInvitations(ctx.workspaceId);
    },

    /** Admins. The link stops working at once. Revoking an accepted or revoked invitation changes nothing. */
    async revokeInvitation(ctx: WorkspaceContext<Tx>, invitationId: string): Promise<void> {
      await authorize(ctx, 'member.invite');
      const store = storeFor(ctx.tx);
      if (!(await store.closeInvitation(ctx.workspaceId, invitationId, 'revokedAt', now()))) return;
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'invitation.revoked',
        subject: { type: 'invitation', id: invitationId },
      });
    },

    /** Public: the invitation behind a link, for the accept page; null for a link that matches none. */
    async findInvitation(token: string): Promise<InvitationView | null> {
      const workspaceId = workspaceOf(token);
      if (!workspaceId) return null;
      return inWorkspace(workspaceId, async (store) => {
        const invitation = await store.findInvitationByHash(workspaceId, hashToken(token), false);
        const workspace = invitation && (await store.findWorkspace(workspaceId));
        if (!invitation || !workspace) return null;
        return { invitation, workspaceName: workspace.name, state: invitationState(invitation, now()) };
      });
    },

    /**
     * The signed-in user accepts: in one transaction they become an active member with the invited role (an admin who
     * is the first in a workspace with no owner and no active admin becomes its owner), get the
     * invitation's job grants, land in the workspace, and the acceptance is audited. `email` is the signed-in user's
     * verified email, from the identity module; it must be the invited one. Throws `invitation_invalid` (no such link,
     * expired, revoked or used), `invitation_email`, `already_member`, or `WorkspacePausedError` while the workspace
     * is not active. `alongside` runs in the same transaction as the new member (their role and job scope), before the
     * acceptance's audit entry, which stays last: the web app makes a one-job hiring owner that job's owner there
     * (AIV-P1-297).
     */
    acceptInvitation(
      user: { userId: string; email: string },
      token: string,
      alongside?: (ctx: WorkspaceContext<Tx>, invitation: Invitation) => Promise<void>,
    ): Promise<{ workspaceId: string }> {
      const workspaceId = workspaceOf(token);
      if (!workspaceId) return Promise.reject(new WorkspaceError('invitation_invalid'));
      return inWorkspace(workspaceId, async (store, tx) => {
        // SAFETY: first, as a yes to their request to join holds it: the second of the two finds the first's member.
        await store.lockPerson(workspaceId, user.userId);
        // Into a group, the members first and then the invitation, as deleting that group takes them.
        // shortcut: with a yes to their request to join and a role change at the same moment (person, members, places)
        // the three can deadlock; PostgreSQL ends one, which changes nothing. Order all three if it is ever seen.
        const peek = await store.findInvitationByHash(workspaceId, hashToken(token), false);
        if (peek?.groupId) await store.lockMembers(workspaceId);
        // SAFETY: for an admin, the workspace row before the invitation, as the console's first-admin actions take them
        // (the other order deadlocks); it also lets only one of two admins joining at once be first.
        if (peek?.role === 'admin') await store.lockWorkspace(workspaceId);
        const invitation = await store.findInvitationByHash(workspaceId, hashToken(token), true);
        if (!invitation || invitationState(invitation, now()) !== 'open')
          throw new WorkspaceError('invitation_invalid');
        // Held to commit like every request context, so a suspension waits; a paused workspace takes no new members.
        const workspace = await store.shareWorkspace(workspaceId);
        if (workspace?.status !== 'active') throw new WorkspacePausedError(workspace?.status ?? 'suspended');
        if (invitation.email !== user.email.trim().toLowerCase()) throw new WorkspaceError('invitation_email');
        const already = await store.findMember(workspaceId, user.userId);
        // SAFETY: a paused person is a member already: an invitation never brings them back (AIV-P2-212).
        if (already && onTeam(already)) throw new WorkspaceError('already_member');
        // A workspace with no owner and no active admin (one the owner data step found without one) gives the owner role
        // to the first admin who joins (ADR-029 point 10), as the data step would: a paused admin is not counted by
        // either, and comes back as an admin. One that has an active admin keeps them: a joiner never passes them. The
        // workspace row is locked above, so two admins joining at once cannot both be first.
        let role: Role = invitation.role;
        if (role === 'admin') {
          const members = await store.listMembers(workspaceId);
          if (!members.some((m) => m.status === 'active' && isAdmin(m.role))) role = 'owner';
        }
        // A client archived since the invitation was sent takes no new grants, as in grantJobAccess.
        const clientIds: string[] = [];
        for (const clientId of invitation.clientIds)
          if ((await store.findClient(workspaceId, clientId))?.archivedAt === null) clientIds.push(clientId);
        const { title, jobIds, invitedBy } = invitation;
        const joining = { userId: user.userId, role, title, jobIds, clientIds };
        const grants = await admit(store, workspaceId, joining, invitedBy, newId);
        // SAFETY: before anything runs as the new member, so their jobs are the group's from the first request.
        if (invitation.groupId && (await store.addGroupMember(workspaceId, invitation.groupId, user.userId)))
          await store.audit(workspaceId, invitedBy, {
            action: 'group.member_added',
            subject: { type: 'group', id: invitation.groupId },
            after: { userId: user.userId },
          });
        await store.closeInvitation(workspaceId, invitation.id, 'acceptedAt', now());
        await store.setActiveWorkspace(user.userId, workspaceId);
        if (alongside) {
          // As every request of the new member runs: their role, and their job scope from the grants just made.
          const reach = await memberReach(store, { workspaceId, userId: user.userId, role });
          await store.setJobScope(reach, reach !== null && role === 'recruiter');
          await alongside(
            {
              userId: user.userId,
              workspaceId,
              role,
              status: 'active',
              tx,
              ...(reach && role === 'recruiter' && { reach }),
            },
            invitation,
          );
        }
        await endJoinRequests(store, workspaceId, user.userId, now(), user.userId);
        await store.audit(workspaceId, user.userId, {
          action: 'invitation.accepted',
          subject: { type: 'invitation', id: invitation.id },
          after: { userId: user.userId, role, grants },
        });
        return { workspaceId };
      });
    },

    /**
     * Admins. Gives an active hiring owner or interviewer exactly these jobs and clients: grants not listed are revoked
     * and new ones granted, each audited. Takes effect on the member's next request.
     */
    async changeJobAccess(ctx: WorkspaceContext<Tx>, userId: string, access: JobAccess): Promise<void> {
      await authorize(ctx, 'job_access.manage');
      const store = storeFor(ctx.tx);
      assertMayManage(await store.lockMembers(ctx.workspaceId), ctx.userId, userId);
      const current = await store.listGrants(ctx.workspaceId, userId);
      const kept = (g: JobGrant) =>
        g.jobId ? access.jobIds.includes(g.jobId) : !!g.clientId && access.clientIds.includes(g.clientId);
      for (const grant of current.filter((g) => !kept(g))) await ports.revokeJobAccess(ctx, grant.id);
      for (const jobId of unique(access.jobIds))
        if (!current.some((g) => g.jobId === jobId)) await ports.grantJobAccess(ctx, { userId, jobId });
      for (const clientId of unique(access.clientIds))
        if (!current.some((g) => g.clientId === clientId)) await ports.grantJobAccess(ctx, { userId, clientId });
    },

    /**
     * Admins. The member loses access on their next request, their job grants go and their active workspace stops
     * pointing here; the owner is never removed (ADR-029 point 10), nor the last admin of a workspace without one.
     */
    async removeMember(ctx: WorkspaceContext<Tx>, userId: string): Promise<void> {
      await authorize(ctx, 'member.invite');
      const store = storeFor(ctx.tx);
      const members = await store.lockMembers(ctx.workspaceId);
      // Removing someone is them stopping being an admin, among other things: the same rule, so never the owner.
      assertCanChangeRole(members, ctx.userId, userId, 'recruiter');
      await assertUndoKept(store, ctx.workspaceId, members, userId, now());
      for (const grant of await store.deleteGrantsOf(ctx.workspaceId, userId))
        await store.audit(ctx.workspaceId, ctx.userId, {
          action: 'job_access.revoked',
          subject: { type: 'member', id: userId },
          before: { grantId: grant.id, jobId: grant.jobId, clientId: grant.clientId },
        });
      await leaveGroups(store, ctx.workspaceId, ctx.userId, userId);
      await store.updateMemberStatus(ctx.workspaceId, userId, 'removed');
      await store.clearActiveWorkspace(userId, ctx.workspaceId);
      await endRequestTo(store, ctx.workspaceId, ctx.userId, userId);
      await endOwnerChange(store, ctx.workspaceId, 'people_changed', userId);
      await endJoinRequests(store, ctx.workspaceId, ctx.userId, now(), userId);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'member.removed',
        subject: { type: 'member', id: userId },
        before: { role: members.find((m) => m.userId === userId)?.role ?? null },
      });
    },

    /**
     * Admins (AIV-P2-212). The person is refused here from their next request and keeps their role, grants, groups,
     * place and connections for `resumeMember`. Whoever pauses is another active admin or the owner, asked under the
     * members lock, so a workspace without an owner always keeps an active admin.
     */
    async pauseMember(ctx: WorkspaceContext<Tx>, userId: string): Promise<void> {
      await authorize(ctx, 'member.invite');
      const store = storeFor(ctx.tx);
      const members = await store.lockMembers(ctx.workspaceId);
      assertMayManage(members, ctx.userId, userId);
      if (!members.some((m) => m.userId === userId && m.status === 'active'))
        throw new WorkspaceError('access_changed');
      await assertUndoKept(store, ctx.workspaceId, members, userId, now());
      await store.updateMemberStatus(ctx.workspaceId, userId, 'paused');
      await endRequestTo(store, ctx.workspaceId, ctx.userId, userId);
      await endOwnerChange(store, ctx.workspaceId, 'people_changed', userId);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'member.paused',
        subject: { type: 'member', id: userId },
      });
    },

    /** Admins (AIV-P2-212). A paused person works here again, as their stored role, grants and groups say. */
    async resumeMember(ctx: WorkspaceContext<Tx>, userId: string): Promise<void> {
      await authorize(ctx, 'member.invite');
      const store = storeFor(ctx.tx);
      const members = await store.lockMembers(ctx.workspaceId);
      assertMayManage(members, ctx.userId, userId);
      if (!members.some((m) => m.userId === userId && m.status === 'paused'))
        throw new WorkspaceError('access_changed');
      await store.updateMemberStatus(ctx.workspaceId, userId, 'active');
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'member.resumed',
        subject: { type: 'member', id: userId },
      });
    },
  };
}
