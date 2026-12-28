'use server';

import { log } from '@credalent/observability';
import {
  WorkspaceError,
  type GroupTarget,
  type WorkspaceContext,
  type WorkspaceErrorCode,
} from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { refusedToNoAccess } from '@/server/noAccess';
import { getWorkspaces, workspaceAction } from '@/server/workspace';
import {
  addToGroupSchema,
  changeGroupSchema,
  groupIdSchema,
  makeGroupSchema,
  type ChangeGroupInput,
  type GroupError,
  type GroupResult,
  type MakeGroupInput,
} from '../domain/groups.ts';
import { assertOwnJobs } from './teamRules.ts';

// The groups page's changes (AIV-P2-216), each from the person's confirm in the preview, in one transaction, and
// authorised and audited again by the workspaces module, whose rules decide.

const ERRORS: Partial<Record<WorkspaceErrorCode, GroupError>> = {
  group_exists: 'nameTaken',
  group_target_taken: 'taken',
  // Someone or something the page showed is gone since: nothing changed, look again.
  group_not_found: 'changed',
  group_leader: 'changed',
  not_found: 'changed',
  client_not_found: 'changed',
  jobs_required: 'changed',
};

const answered = async (run: () => Promise<unknown>): Promise<GroupResult> => {
  try {
    await run();
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    const known = error instanceof WorkspaceError ? ERRORS[error.code] : undefined;
    if (known) return { ok: false, error: known };
    // The name only: an error's detail can repeat what was typed (AGENTS.md 1.2).
    log.error({ area: 'groups', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'group change failed');
    return { ok: false, error: 'failed' };
  }
  // What people see changes with their groups: every page that lists jobs or people is read again.
  revalidatePath('/app', 'layout');
  return { ok: true };
};

/** An agency's group holds clients, an in-house team's jobs; a job must be the workspace's own (ADR-029 point 11). */
const targets = async (ctx: WorkspaceContext, ids: string[]): Promise<GroupTarget[]> => {
  if ((await getWorkspaces().getWorkspace(ctx))?.type === 'agency') return ids.map((clientId) => ({ clientId }));
  await assertOwnJobs(ctx, ids);
  return ids.map((jobId) => ({ jobId }));
};

const make = workspaceAction(
  'group.manage',
  async (ctx, { name, leaderId, targets: ids }) => {
    const held = await targets(ctx, ids);
    await getWorkspaces().createGroup(ctx, {
      name,
      leaderUserId: leaderId,
      clientIds: held.flatMap((target) => target.clientId ?? []),
      jobIds: held.flatMap((target) => target.jobId ?? []),
    });
  },
  { input: makeGroupSchema },
);

const change = workspaceAction(
  'group.manage',
  async (ctx, input) => {
    const workspaces = getWorkspaces();
    const { groupId } = input;
    const agency = (await workspaces.getWorkspace(ctx))?.type === 'agency';
    if (input.name !== undefined) await workspaces.renameGroup(ctx, groupId, input.name);
    if (input.leaderId !== undefined) {
      // A new leader joins the group first: adding someone who is in it already changes nothing.
      await workspaces.addGroupMember(ctx, groupId, input.leaderId);
      await workspaces.setGroupLeader(ctx, groupId, input.leaderId);
    }
    for (const userId of input.removePeople) await workspaces.removeGroupMember(ctx, groupId, userId);
    for (const id of input.removeTargets)
      await workspaces.removeGroupTarget(ctx, groupId, agency ? { clientId: id } : { jobId: id });
    for (const target of await targets(ctx, input.addTargets)) await workspaces.addGroupTarget(ctx, groupId, target);
  },
  { input: changeGroupSchema },
);

const remove = workspaceAction('group.manage', (ctx, { groupId }) => getWorkspaces().deleteGroup(ctx, groupId), {
  input: groupIdSchema,
});

// SAFETY: the role alone gives nothing: the module asks whether this recruiter leads this group, under its lock.
const add = workspaceAction(
  'group.lead',
  (ctx, { groupId, userId }) => getWorkspaces().addGroupMember(ctx, groupId, userId),
  { input: addToGroupSchema },
);

/** "Make the group": the owner and admins. */
export async function makeGroup(input: MakeGroupInput): Promise<GroupResult> {
  return answered(() => make(input));
}

/** "Edit" (the name, the leader, who leaves, the clients or jobs), all or nothing: the owner and admins. */
export async function changeGroup(input: ChangeGroupInput): Promise<GroupResult> {
  return answered(() => change(input));
}

/** Its people, clients and jobs stay in the company; its open invitations end: the owner and admins. */
export async function deleteGroup(input: { groupId: string }): Promise<GroupResult> {
  return answered(() => remove(input));
}

/** "Add someone" who is on the team already: the owner, admins and the group's leader. */
export async function addToGroup(input: { groupId: string; userId: string }): Promise<GroupResult> {
  return answered(() => add(input));
}
