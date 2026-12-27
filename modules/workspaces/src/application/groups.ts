import { groupName, type Group, type JobChoice } from '../domain/groups.ts';
import { ForbiddenError, isAdmin, type Action } from '../domain/permissions.ts';
import { WorkspaceError } from '../domain/workspace.ts';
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
  authorize(ctx: WorkspaceContext<Tx>, action: Action): Promise<void>;
};

const named = (name: string) => {
  const valid = groupName(name);
  if (!valid) throw new WorkspaceError('group_name');
  return valid;
};

/** The group, or `group_not_found`. */
const found = async (store: WorkspaceStore, workspaceId: string, groupId: string) => {
  const group = (await store.listGroups(workspaceId)).find((g) => g.id === groupId);
  if (!group) throw new WorkspaceError('group_not_found');
  return group;
};

/**
 * Groups of people, clients and jobs, and a recruiter's choice for one job (AIV-P2-214, AIV-P2-215, ADR-029 point
 * 11). The owner and admins only. Every change runs under the members lock, taken first as every member change takes
 * it, and is audited last with ids only.
 * shortcut: a job id is not checked against the jobs module, which this module cannot read; the web action reads the
 * job through the jobs contract first, as it does for a job grant.
 */
export function groupsUseCases<Tx>({ storeFor, newId, authorize }: GroupsPorts<Tx>) {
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
  const record = (store: WorkspaceStore, ctx: WorkspaceContext<Tx>, action: GroupAction, groupId: string, after = {}) =>
    store.audit(ctx.workspaceId, ctx.userId, { action, subject: { type: 'group', id: groupId }, after });

  const addMember = async (store: WorkspaceStore, ctx: WorkspaceContext<Tx>, groupId: string, userId: string) => {
    if (await store.addGroupMember(ctx.workspaceId, groupId, userId))
      await record(store, ctx, 'group.member_added', groupId, { userId });
  };
  /** An agency's group holds clients, an in-house team's holds jobs; each client and job is in one group at most. */
  const addTarget = async (store: WorkspaceStore, ctx: WorkspaceContext<Tx>, groupId: string, target: GroupTarget) => {
    // `withWorkspace` holds the workspace row shared until commit, so its type cannot change under this read.
    const agency = (await store.findWorkspace(ctx.workspaceId))?.type === 'agency';
    if (target.clientId) {
      if (!agency) throw new WorkspaceError('not_agency');
      const client = await store.findClient(ctx.workspaceId, target.clientId);
      if (!client || client.archivedAt) throw new WorkspaceError('client_not_found');
    } else if (agency) throw new WorkspaceError('group_clients_only');
    await store.addGroupTarget(ctx.workspaceId, groupId, target);
    await record(store, ctx, 'group.target_added', groupId, target);
  };

  return {
    async listGroups(ctx: WorkspaceContext<Tx>): Promise<Group[]> {
      await authorize(ctx, 'group.view');
      return storeFor(ctx.tx).listGroups(ctx.workspaceId);
    },

    /** Nobody's access changes until something reads groups for access (AIV-P2-215). */
    async createGroup(ctx: WorkspaceContext<Tx>, input: CreateGroupInput): Promise<Group> {
      const { store, active } = await managing(ctx);
      const name = named(input.name);
      const people = [...new Set([input.leaderUserId, ...(input.memberUserIds ?? [])])];
      if (!people.every(active)) throw new WorkspaceError('not_found');
      const id = newId();
      await store.insertGroup(ctx.workspaceId, { id, name });
      await store.addGroupMember(ctx.workspaceId, id, input.leaderUserId);
      await store.setGroupLeader(ctx.workspaceId, id, input.leaderUserId);
      await record(store, ctx, 'group.created', id, { leaderUserId: input.leaderUserId });
      for (const userId of people.slice(1)) await addMember(store, ctx, id, userId);
      for (const clientId of input.clientIds ?? []) await addTarget(store, ctx, id, { clientId });
      for (const jobId of input.jobIds ?? []) await addTarget(store, ctx, id, { jobId });
      return found(store, ctx.workspaceId, id);
    },

    async renameGroup(ctx: WorkspaceContext<Tx>, groupId: string, name: string): Promise<void> {
      const { store } = await managing(ctx);
      await found(store, ctx.workspaceId, groupId);
      await store.renameGroup(ctx.workspaceId, groupId, named(name));
      await record(store, ctx, 'group.renamed', groupId);
    },

    /** Its people, clients and jobs stay in the workspace and belong to no group. */
    async deleteGroup(ctx: WorkspaceContext<Tx>, groupId: string): Promise<void> {
      const { store } = await managing(ctx);
      await found(store, ctx.workspaceId, groupId);
      await store.deleteGroup(ctx.workspaceId, groupId);
      await record(store, ctx, 'group.deleted', groupId);
    },

    /** The leader must already be in the group (`group_leader`). */
    async setGroupLeader(ctx: WorkspaceContext<Tx>, groupId: string, userId: string): Promise<void> {
      const { store, active } = await managing(ctx);
      const group = await found(store, ctx.workspaceId, groupId);
      if (!active(userId) || !group.memberUserIds.includes(userId)) throw new WorkspaceError('group_leader');
      if (group.leaderUserId === userId) return;
      await store.setGroupLeader(ctx.workspaceId, groupId, userId);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'group.leader_set',
        subject: { type: 'group', id: groupId },
        before: { leaderUserId: group.leaderUserId },
        after: { leaderUserId: userId },
      });
    },

    /** An active member of this workspace (`not_found` otherwise). Adding twice changes nothing. */
    async addGroupMember(ctx: WorkspaceContext<Tx>, groupId: string, userId: string): Promise<void> {
      const { store, active } = await managing(ctx);
      await found(store, ctx.workspaceId, groupId);
      if (!active(userId)) throw new WorkspaceError('not_found');
      await addMember(store, ctx, groupId, userId);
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
    },

    async removeGroupTarget(ctx: WorkspaceContext<Tx>, groupId: string, target: GroupTarget): Promise<void> {
      const { store } = await managing(ctx);
      if (await store.removeGroupTarget(ctx.workspaceId, groupId, target))
        await record(store, ctx, 'group.target_removed', groupId, target);
    },

    /**
     * Called by the jobs module before it stores a new job (AIV-P2-215): a recruiter in a group who adds a job that no
     * group of theirs holds through its client keeps it, as "Works on it", audited, and their scope takes it for the
     * rest of this request. Nothing for anyone else. Choosing a group for a new job is the groups screen's.
     */
    async keepNewJob(ctx: WorkspaceContext<Tx>, job: { jobId: string; clientId: string | null }): Promise<void> {
      if (!ctx.reach || (job.clientId && ctx.reach.clientIds.includes(job.clientId))) return;
      const store = storeFor(ctx.tx);
      await store.setJobChoice(ctx.workspaceId, {
        userId: ctx.userId,
        jobId: job.jobId,
        choice: 'work',
        setBy: ctx.userId,
      });
      ctx.reach.jobIds.push(job.jobId);
      await store.setJobScope(ctx.reach);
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
