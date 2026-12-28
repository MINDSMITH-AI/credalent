import { DbQueryError, type Tx } from '@credalent/db/client';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { GroupStore, GroupTarget } from '../application/groups.ts';
import { WorkspaceError } from '../domain/workspace.ts';
import { invitation, recruiterJob, workGroup, workGroupClient, workGroupJob, workGroupMember } from './schema.ts';

/** Maps the unique indexes to the refusals the use cases promise; anything else is rethrown. */
const refused = (error: unknown): never => {
  if (error instanceof DbQueryError && error.constraint === 'work_group_workspace_name_idx')
    throw new WorkspaceError('group_exists');
  if (
    error instanceof DbQueryError &&
    (error.constraint === 'work_group_client_workspace_id_client_id_pk' ||
      error.constraint === 'work_group_job_workspace_id_job_id_pk')
  )
    throw new WorkspaceError('group_target_taken');
  throw error;
};

/** One client or job row of one group. */
const targetOf = (workspaceId: string, groupId: string, target: GroupTarget) =>
  target.clientId
    ? and(
        eq(workGroupClient.workspaceId, workspaceId),
        eq(workGroupClient.groupId, groupId),
        eq(workGroupClient.clientId, target.clientId),
      )
    : and(
        eq(workGroupJob.workspaceId, workspaceId),
        eq(workGroupJob.groupId, groupId),
        eq(workGroupJob.jobId, target.jobId ?? ''),
      );

/**
 * The group tables over a workspace-scoped transaction. The `workspace_id` filter here is the first layer; row-level
 * security on the transaction's `app.workspace_id` is the second (ADR-005).
 */
export function groupStore(tx: Tx): GroupStore {
  return {
    async listGroups(workspaceId) {
      const groups = await tx
        .select({ id: workGroup.id, name: workGroup.name })
        .from(workGroup)
        .where(eq(workGroup.workspaceId, workspaceId))
        .orderBy(workGroup.createdAt, workGroup.id);
      const members = await tx.select().from(workGroupMember).where(eq(workGroupMember.workspaceId, workspaceId));
      const clients = await tx.select().from(workGroupClient).where(eq(workGroupClient.workspaceId, workspaceId));
      const jobs = await tx.select().from(workGroupJob).where(eq(workGroupJob.workspaceId, workspaceId));
      return groups.map((g) => {
        const people = members.filter((m) => m.groupId === g.id);
        return {
          ...g,
          leaderUserId: people.find((m) => m.leader)?.userId ?? null,
          memberUserIds: people.map((m) => m.userId),
          clientIds: clients.filter((c) => c.groupId === g.id).map((c) => c.clientId),
          jobIds: jobs.filter((j) => j.groupId === g.id).map((j) => j.jobId),
        };
      });
    },
    async insertGroup(workspaceId, group) {
      await tx
        .insert(workGroup)
        .values({ workspaceId, ...group })
        .catch(refused);
    },
    async renameGroup(workspaceId, groupId, name) {
      await tx
        .update(workGroup)
        .set({ name })
        .where(and(eq(workGroup.workspaceId, workspaceId), eq(workGroup.id, groupId)))
        .catch(refused);
    },
    async endGroupInvitations(workspaceId, groupId, at) {
      // An invitation being stored holds the group's row through its foreign key: this waits for it, and then sees it.
      await tx
        .select({ id: workGroup.id })
        .from(workGroup)
        .where(and(eq(workGroup.workspaceId, workspaceId), eq(workGroup.id, groupId)))
        .for('update');
      const rows = await tx
        .update(invitation)
        .set({ revokedAt: at })
        .where(
          and(
            eq(invitation.workspaceId, workspaceId),
            eq(invitation.groupId, groupId),
            isNull(invitation.acceptedAt),
            isNull(invitation.revokedAt),
          ),
        )
        .returning({ id: invitation.id });
      return rows.map((r) => r.id);
    },
    async deleteGroup(workspaceId, groupId) {
      await tx.delete(workGroup).where(and(eq(workGroup.workspaceId, workspaceId), eq(workGroup.id, groupId)));
    },
    async addGroupMember(workspaceId, groupId, userId) {
      const rows = await tx
        .insert(workGroupMember)
        .values({ workspaceId, groupId, userId })
        .onConflictDoNothing()
        .returning({ userId: workGroupMember.userId });
      return rows.length > 0;
    },
    async removeGroupMember(workspaceId, groupId, userId) {
      const rows = await tx
        .delete(workGroupMember)
        .where(
          and(
            eq(workGroupMember.workspaceId, workspaceId),
            eq(workGroupMember.groupId, groupId),
            eq(workGroupMember.userId, userId),
          ),
        )
        .returning({ userId: workGroupMember.userId });
      return rows.length > 0;
    },
    async setGroupLeader(workspaceId, groupId, userId) {
      const inGroup = and(eq(workGroupMember.workspaceId, workspaceId), eq(workGroupMember.groupId, groupId));
      // Two statements: the one-leader index is checked row by row, so the old leader goes first.
      await tx.update(workGroupMember).set({ leader: false }).where(inGroup);
      await tx
        .update(workGroupMember)
        .set({ leader: true })
        .where(and(inGroup, eq(workGroupMember.userId, userId)));
    },
    async addGroupTarget(workspaceId, groupId, target) {
      await (
        target.clientId
          ? tx.insert(workGroupClient).values({ workspaceId, groupId, clientId: target.clientId })
          : tx.insert(workGroupJob).values({ workspaceId, groupId, jobId: target.jobId ?? '' })
      ).catch(refused);
    },
    async removeGroupTarget(workspaceId, groupId, target) {
      const rows = await (target.clientId
        ? tx
            .delete(workGroupClient)
            .where(targetOf(workspaceId, groupId, target))
            .returning({ id: workGroupClient.groupId })
        : tx
            .delete(workGroupJob)
            .where(targetOf(workspaceId, groupId, target))
            .returning({ id: workGroupJob.groupId }));
      return rows.length > 0;
    },
    async leaveGroups(workspaceId, userId) {
      const rows = await tx
        .delete(workGroupMember)
        .where(and(eq(workGroupMember.workspaceId, workspaceId), eq(workGroupMember.userId, userId)))
        .returning({ groupId: workGroupMember.groupId });
      return rows.map((r) => r.groupId);
    },
    async groupsOf(workspaceId, userId) {
      const mine = await tx
        .select({ groupId: workGroupMember.groupId })
        .from(workGroupMember)
        .where(and(eq(workGroupMember.workspaceId, workspaceId), eq(workGroupMember.userId, userId)));
      if (mine.length === 0) return [];
      const ids = mine.map((m) => m.groupId);
      const clients = await tx
        .select()
        .from(workGroupClient)
        .where(and(eq(workGroupClient.workspaceId, workspaceId), inArray(workGroupClient.groupId, ids)));
      const jobs = await tx
        .select()
        .from(workGroupJob)
        .where(and(eq(workGroupJob.workspaceId, workspaceId), inArray(workGroupJob.groupId, ids)));
      return ids.map((id) => ({
        clientIds: clients.filter((c) => c.groupId === id).map((c) => c.clientId),
        jobIds: jobs.filter((j) => j.groupId === id).map((j) => j.jobId),
      }));
    },
    listJobChoices: (workspaceId, userId) =>
      tx
        .select({ jobId: recruiterJob.jobId, choice: recruiterJob.choice })
        .from(recruiterJob)
        .where(and(eq(recruiterJob.workspaceId, workspaceId), eq(recruiterJob.userId, userId))),
    async setJobChoice(workspaceId, { userId, jobId, choice, setBy }) {
      const one = and(
        eq(recruiterJob.workspaceId, workspaceId),
        eq(recruiterJob.userId, userId),
        eq(recruiterJob.jobId, jobId),
      );
      const [before] = await tx.select({ choice: recruiterJob.choice }).from(recruiterJob).where(one);
      if (choice === null) await tx.delete(recruiterJob).where(one);
      else
        await tx
          .insert(recruiterJob)
          .values({ workspaceId, userId, jobId, choice, setBy })
          .onConflictDoUpdate({
            target: [recruiterJob.workspaceId, recruiterJob.userId, recruiterJob.jobId],
            set: { choice, setBy },
          });
      return before?.choice ?? null;
    },
    async deleteJobChoicesOf(workspaceId, userId) {
      await tx
        .delete(recruiterJob)
        .where(and(eq(recruiterJob.workspaceId, workspaceId), eq(recruiterJob.userId, userId)));
    },
  };
}
