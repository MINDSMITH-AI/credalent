import { groupName, LEADER_ADDS, type Group, type JobChoice } from '../domain/groups.ts';
import { ForbiddenError, isAdmin, recruits, type Action } from '../domain/permissions.ts';
import { WorkspaceError, type Member } from '../domain/workspace.ts';
import type { WorkspaceContext } from './context.ts';
import type { WorkspaceStore } from './workspaces.ts';

/** A client of the workspace, or a job by its opaque id. */
export type GroupTarget = { clientId: string; jobId?: never } | { jobId: string; clientId?: never };

/** The group tables over a workspace-scoped transaction (AIV-P2-214). */
export type GroupStore = {
  listGroups(workspaceId: string): Promise<Group[]>;
  /** Throws `WorkspaceError('group_exists')` when the name is taken, whatever its case. */
  insertGroup(workspaceId: string, group: { id: string; name: string }): Promise<void>;
  /** Throws `WorkspaceError('group_exists')` when the name is taken. */
  renameGroup(workspaceId: string, groupId: string, name: string): Promise<void>;
  /** Revokes the group's invitations still unanswered, and keeps new ones out until commit; their ids. */
  endGroupInvitations(workspaceId: string, groupId: string, at: Date): Promise<string[]>;
  /** Deletes the group with its member, client and job rows; the people, clients and jobs themselves stay. */
  deleteGroup(workspaceId: string, groupId: string): Promise<void>;
  /** False when the person was already in the group. */
  addGroupMember(workspaceId: string, groupId: string, userId: string): Promise<boolean>;
  removeGroupMember(workspaceId: string, groupId: string, userId: string): Promise<boolean>;
  /** Makes this member the group's one leader. */
  setGroupLeader(workspaceId: string, groupId: string, userId: string): Promise<void>;
  /** Throws `WorkspaceError('group_target_taken')` when the client or job is in a group already, this one included. */
  addGroupTarget(workspaceId: string, groupId: string, target: GroupTarget): Promise<void>;
  removeGroupTarget(workspaceId: string, groupId: string, target: GroupTarget): Promise<boolean>;
  /** Takes the person out of every group; the ids of the groups they were in. */
  leaveGroups(workspaceId: string, userId: string): Promise<string[]>;
  /** The clients and jobs of each group the person is in; empty for someone in no group. */
  groupsOf(workspaceId: string, userId: string): Promise<Pick<Group, 'clientIds' | 'jobIds'>[]>;
  listJobChoices(workspaceId: string, userId: string): Promise<{ jobId: string; choice: JobChoice }[]>;
  /** Stores the choice, or removes it for null; the choice it replaced, or null. */
  setJobChoice(
    workspaceId: string,
    choice: { userId: string; jobId: string; choice: JobChoice | null; setBy: string },
  ): Promise<JobChoice | null>;
  deleteJobChoicesOf(workspaceId: string, userId: string): Promise<void>;
};

export type CreateGroupInput = {
  name: string;
  leaderUserId: string;
  /** Other people in the group; the leader is always in it. */
  memberUserIds?: string[];
  clientIds?: string[];
  jobIds?: string[];
};

export type GroupsPorts<Tx> = {
  storeFor(tx: Tx): WorkspaceStore;
  newId(): string;
  now(): Date;
  authorize(ctx: WorkspaceContext<Tx>, action: Action): Promise<void>;
};

const named = (name: string) => {
  const valid = groupName(name);
  if (!valid) throw new WorkspaceError('group_name');
  return valid;
};

const assertMayLead = (member: Member | undefined) => {
  if (!member || !recruits(member.role)) throw new WorkspaceError('group_leader');
};

/** The group, or `group_not_found`. */
const found = async (store: WorkspaceStore, workspaceId: string, groupId: string) => {
  const group = (await store.listGroups(workspaceId)).find((g) => g.id === groupId);
  if (!group) throw new WorkspaceError('group_not_found');
  return group;
};

/**
 * SAFETY: the group, once this person leads it now: an active recruiter named its leader (AIV-P2-216). Anyone else is
 * refused, for a group that does not exist too. Asked again under the members lock before anything is written: a leader
 * replaced, removed or given another role meanwhile adds nobody.
 */
export async function assertLeads(
  store: WorkspaceStore,
  { workspaceId, userId }: { workspaceId: string; userId: string },
  groupId: string,
): Promise<Group> {
  const me = await store.findMember(workspaceId, userId);
  const group = (await store.listGroups(workspaceId)).find((g) => g.id === groupId);
  if (me?.status !== 'active' || me.role !== 'recruiter' || group?.leaderUserId !== userId) throw new ForbiddenError();
  return group;
}

/**
 * Groups of people, clients and jobs, and a recruiter's choice for one job (AIV-P2-214, AIV-P2-215, ADR-029 point
 * 11). The owner and admins, except where a group's leader is named (AIV-P2-216). Every change runs under the members lock, taken first as every member change takes
 * it, and is audited last with ids only.
 * shortcut: a job id is not checked against the jobs module, which this module cannot read; the web action reads the
 * job through the jobs contract first, as it does for a job grant.
 */
export function groupsUseCases<Tx>({ storeFor, newId, now, authorize }: GroupsPorts<Tx>) {
  /** The store and the locked members, once the caller is still the owner or an admin under that lock. */
  const managing = async (ctx: WorkspaceContext<Tx>) => {
    await authorize(ctx, 'group.manage');
    const store = storeFor(ctx.tx);
    const members = await store.lockMembers(ctx.workspaceId);
    const active = (userId: string) => members.find((m) => m.userId === userId && m.status === 'active');
    // SAFETY: `ctx.role` was read before the lock: a role change committed meanwhile must refuse this one.
    const me = active(ctx.userId);
    if (!me || !isAdmin(me.role)) throw new ForbiddenError();
    return { store, active };
  };
  /** The same for the leader of this one group. */
  const leading = async (ctx: WorkspaceContext<Tx>, groupId: string) => {
    await authorize(ctx, 'group.lead');
    const store = storeFor(ctx.tx);
    const members = await store.lockMembers(ctx.workspaceId);
    await assertLeads(store, ctx, groupId);
    return { store, active: (userId: string) => members.find((m) => m.userId === userId && m.status === 'active') };
  };
  const record = (store: WorkspaceStore, ctx: WorkspaceContext<Tx>, action: GroupAction, groupId: string, after = {}) =>
    store.audit(ctx.workspaceId, ctx.userId, { action, subject: { type: 'group', id: groupId }, after });

  /** An agency's group holds clients, an in-house team's holds jobs; each client and job is in one group at most. */
  const addTarget = async (store: WorkspaceStore, ctx: WorkspaceContext<Tx>, groupId: string, target: GroupTarget) => {
    // Locked as `addClient` and `setWorkspaceType` lock it, so the type cannot change under this add.
    const agency = (await store.lockWorkspace(ctx.workspaceId))?.type === 'agency';
    if (target.clientId) {
      if (!agency) throw new WorkspaceError('not_agency');
      const client = await store.findClient(ctx.workspaceId, target.clientId);
      if (!client || client.archivedAt) throw new WorkspaceError('client_not_found');
    } else if (agency) throw new WorkspaceError('group_clients_only');
    await store.addGroupTarget(ctx.workspaceId, groupId, target);
  };

  return {
    /** Every group for the owner and admins; a leader's own; anyone who leads none is refused. */
    async listGroups(ctx: WorkspaceContext<Tx>): Promise<Group[]> {
      const admin = isAdmin(ctx.role);
      // A read, so a paused workspace's leader still sees their group; the role alone gives nothing.
      await authorize(ctx, admin ? 'group.view' : 'team.roles');
      const groups = await storeFor(ctx.tx).listGroups(ctx.workspaceId);
      if (admin) return groups;
      const led = groups.filter((g) => g.leaderUserId === ctx.userId);
      if (led.length === 0) throw new ForbiddenError();
      return led;
    },

    /** The groups this person leads as a recruiter, for the screens to offer them; empty for everyone else. */
    async ledGroups(ctx: WorkspaceContext<Tx>): Promise<Group[]> {
      if (ctx.role !== 'recruiter') return [];
      return (await storeFor(ctx.tx).listGroups(ctx.workspaceId)).filter((g) => g.leaderUserId === ctx.userId);
    },

    /**
     * How many groups each person is in, for the preview of who will see more or less: the owner, admins and leaders.
     * A leader learns the number only, never which other group it is.
     */
    async groupCounts(ctx: WorkspaceContext<Tx>): Promise<Map<string, number>> {
      const groups = await storeFor(ctx.tx).listGroups(ctx.workspaceId);
      if (isAdmin(ctx.role)) await authorize(ctx, 'group.view');
      else if (!groups.some((g) => g.leaderUserId === ctx.userId) || ctx.role !== 'recruiter')
        throw new ForbiddenError();
      const counts = new Map<string, number>();
      for (const id of groups.flatMap((g) => g.memberUserIds)) counts.set(id, (counts.get(id) ?? 0) + 1);
      return counts;
    },

    /** Every write first, then the entries: a recruiter put in the group sees only its work from their next request. */
    async createGroup(ctx: WorkspaceContext<Tx>, input: CreateGroupInput): Promise<Group> {
      const { store, active } = await managing(ctx);
      const name = named(input.name);
      const people = [...new Set([input.leaderUserId, ...(input.memberUserIds ?? [])])];
      if (!people.every(active)) throw new WorkspaceError('not_found');
      assertMayLead(active(input.leaderUserId));
      const id = newId();
      await store.insertGroup(ctx.workspaceId, { id, name });
      await store.addGroupMember(ctx.workspaceId, id, input.leaderUserId);
      await store.setGroupLeader(ctx.workspaceId, id, input.leaderUserId);
      const targets: GroupTarget[] = [
        ...(input.clientIds ?? []).map((clientId) => ({ clientId })),
        ...(input.jobIds ?? []).map((jobId) => ({ jobId })),
      ];
      for (const userId of people.slice(1)) await store.addGroupMember(ctx.workspaceId, id, userId);
      for (const target of targets) await addTarget(store, ctx, id, target);
      await record(store, ctx, 'group.created', id, { leaderUserId: input.leaderUserId });
      for (const userId of people.slice(1)) await record(store, ctx, 'group.member_added', id, { userId });
      for (const target of targets) await record(store, ctx, 'group.target_added', id, target);
      return found(store, ctx.workspaceId, id);
    },

    async renameGroup(ctx: WorkspaceContext<Tx>, groupId: string, name: string): Promise<void> {
      const { store } = await managing(ctx);
      await found(store, ctx.workspaceId, groupId);
      await store.renameGroup(ctx.workspaceId, groupId, named(name));
      await record(store, ctx, 'group.renamed', groupId);
    },

    /**
     * Its people, clients and jobs stay in the workspace and belong to no group. A recruiter left in no group sees
     * every job again, so the log names each person, client and job the group held. Its open invitations stop working:
     * whoever was invited into it would otherwise join seeing every job.
     */
    async deleteGroup(ctx: WorkspaceContext<Tx>, groupId: string): Promise<void> {
      const { store } = await managing(ctx);
      await found(store, ctx.workspaceId, groupId);
      const ended = await store.endGroupInvitations(ctx.workspaceId, groupId, now());
      // Read once the group's row is held: a yes to a request to join may have just put someone in it.
      const group = await found(store, ctx.workspaceId, groupId);
      await store.deleteGroup(ctx.workspaceId, groupId);
      for (const id of ended)
        await store.audit(ctx.workspaceId, ctx.userId, {
          action: 'invitation.revoked',
          subject: { type: 'invitation', id },
        });
      for (const userId of group.memberUserIds) await record(store, ctx, 'group.member_removed', groupId, { userId });
      for (const clientId of group.clientIds) await record(store, ctx, 'group.target_removed', groupId, { clientId });
      for (const jobId of group.jobIds) await record(store, ctx, 'group.target_removed', groupId, { jobId });
      await record(store, ctx, 'group.deleted', groupId);
    },

    /** The leader must already be in the group and work as a recruiter, admin or the owner (`group_leader`). */
    async setGroupLeader(ctx: WorkspaceContext<Tx>, groupId: string, userId: string): Promise<void> {
      const { store, active } = await managing(ctx);
      const group = await found(store, ctx.workspaceId, groupId);
      if (!active(userId) || !group.memberUserIds.includes(userId)) throw new WorkspaceError('group_leader');
      assertMayLead(active(userId));
      if (group.leaderUserId === userId) return;
      await store.setGroupLeader(ctx.workspaceId, groupId, userId);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'group.leader_set',
        subject: { type: 'group', id: groupId },
        before: { leaderUserId: group.leaderUserId },
        after: { leaderUserId: userId },
      });
    },

    /**
     * An active member of this workspace (`not_found` otherwise). Adding twice changes nothing. The group's leader adds
     * recruiters and interviewers to it (AIV-P2-216); nobody else is theirs to add.
     */
    async addGroupMember(ctx: WorkspaceContext<Tx>, groupId: string, userId: string): Promise<void> {
      const { store, active } = isAdmin(ctx.role) ? await managing(ctx) : await leading(ctx, groupId);
      await found(store, ctx.workspaceId, groupId);
      const person = active(userId);
      if (!person) throw new WorkspaceError('not_found');
      // SAFETY: mutation-checked in groups.test.ts: a leader never adds an admin, the owner or a hiring owner.
      if (!isAdmin(ctx.role) && !LEADER_ADDS.includes(person.role)) throw new ForbiddenError();
      if (await store.addGroupMember(ctx.workspaceId, groupId, userId))
        await record(store, ctx, 'group.member_added', groupId, { userId });
    },

    /** Never the leader (`group_leader`): another is chosen first. */
    async removeGroupMember(ctx: WorkspaceContext<Tx>, groupId: string, userId: string): Promise<void> {
      const { store } = await managing(ctx);
      const group = await found(store, ctx.workspaceId, groupId);
      if (group.leaderUserId === userId) throw new WorkspaceError('group_leader');
      if (await store.removeGroupMember(ctx.workspaceId, groupId, userId))
        await record(store, ctx, 'group.member_removed', groupId, { userId });
    },

    async addGroupTarget(ctx: WorkspaceContext<Tx>, groupId: string, target: GroupTarget): Promise<void> {
      const { store } = await managing(ctx);
      await found(store, ctx.workspaceId, groupId);
      await addTarget(store, ctx, groupId, target);
      await record(store, ctx, 'group.target_added', groupId, target);
    },

    async removeGroupTarget(ctx: WorkspaceContext<Tx>, groupId: string, target: GroupTarget): Promise<void> {
      const { store } = await managing(ctx);
      if (await store.removeGroupTarget(ctx.workspaceId, groupId, target))
        await record(store, ctx, 'group.target_removed', groupId, target);
    },

    /**
     * Called by the jobs module before it stores a new job (AIV-P2-215): a recruiter in a group who adds a job that no
     * group of theirs holds through its client keeps it, as "Works on it", audited, and their scope takes it for the
     * rest of this request. A job for a client outside their groups is refused. Nothing for anyone else. Choosing a
     * group for a new job is the groups screen's. Its entry is written before the job's own writes (AGENTS.md 3.6 names
     * it): the job's `job.created` stays the last.
     */
    async keepNewJob(ctx: WorkspaceContext<Tx>, job: { jobId: string; clientId: string | null }): Promise<void> {
      if (!ctx.reach || (job.clientId && ctx.reach.clientIds.includes(job.clientId))) return;
      // A client they list only because an admin gave them one of its jobs is not theirs to add jobs for.
      if (job.clientId) throw new ForbiddenError();
      const store = storeFor(ctx.tx);
      // The members lock first, as every member change takes it: the row below is keyed to the member, and saving the
      // job locks the members next (`setJobOwner`).
      await store.lockMembers(ctx.workspaceId);
      await store.setJobChoice(ctx.workspaceId, {
        userId: ctx.userId,
        jobId: job.jobId,
        choice: 'work',
        setBy: ctx.userId,
      });
      ctx.reach.jobIds.push(job.jobId);
      await store.setJobScope(ctx.reach, true);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'job_access.choice_set',
        subject: { type: 'member', id: ctx.userId },
        before: { jobId: job.jobId, choice: null },
        after: { jobId: job.jobId, choice: 'work' },
      });
    },

    /** A recruiter's choices, for the person's page. */
    async listJobChoices(ctx: WorkspaceContext<Tx>, userId: string) {
      await authorize(ctx, 'group.view');
      return storeFor(ctx.tx).listJobChoices(ctx.workspaceId, userId);
    },

    /**
     * "Not on it", "Can look" or "Works on it" for one active recruiter on one job, or null to let their groups decide
     * again. It takes effect on their next request, and does nothing while they are in no group.
     */
    async setJobChoice(
      ctx: WorkspaceContext<Tx>,
      input: { userId: string; jobId: string; choice: JobChoice | null },
    ): Promise<void> {
      const { store, active } = await managing(ctx);
      const member = active(input.userId);
      if (!member) throw new WorkspaceError('not_found');
      if (member.role !== 'recruiter') throw new WorkspaceError('choice_role');
      const before = await store.setJobChoice(ctx.workspaceId, { ...input, setBy: ctx.userId });
      if (before === input.choice) return;
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'job_access.choice_set',
        subject: { type: 'member', id: input.userId },
        before: { jobId: input.jobId, choice: before },
        after: { jobId: input.jobId, choice: input.choice },
      });
    },
  };
}

type GroupAction =
  | 'group.created'
  | 'group.renamed'
  | 'group.deleted'
  | 'group.member_added'
  | 'group.member_removed'
  | 'group.target_added'
  | 'group.target_removed';

/**
 * Takes a person who is being removed from the workspace out of their groups and drops their per-job choices
 * (AIV-P2-214), each group audited. A group they led has no leader until an admin names one. Called under the members
 * lock, before the removal's own entry.
 */
export async function leaveGroups(store: WorkspaceStore, workspaceId: string, actorUserId: string, userId: string) {
  await store.deleteJobChoicesOf(workspaceId, userId);
  for (const groupId of await store.leaveGroups(workspaceId, userId))
    await store.audit(workspaceId, actorUserId, {
      action: 'group.member_removed',
      subject: { type: 'group', id: groupId },
      after: { userId },
    });
}
