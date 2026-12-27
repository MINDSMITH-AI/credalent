import 'server-only';
import { onTeam, type WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { featureState } from '@/server/features';
import { getJobs } from '@/server/jobs';
import { getWorkspaces } from '@/server/workspace';
import type { Option, Places } from '../domain/members.ts';

export type AddPeopleData = {
  /** Every job of the workspace, for the job picker. */
  jobs: Option[];
  /** An agency's clients that are not archived; null for an in-house team. */
  clients: Option[] | null;
  /** How long an invitation's link works (the workspace's `invitationDays`). */
  days: number;
  /** Places used and the plan's limit; null where nothing is limited (the pilot). */
  places: Places | null;
  /** The addresses of the people on the team, so the form can name one before sending; the action checks again. */
  onTeam: string[];
};

/**
 * The team's addresses, paused members' too (AIV-P2-212), lower-case. The workspaces module holds user ids only, so the addresses are read from
 * identity, in the context's transaction (a second pooled connection while it is held can exhaust the pool). The caller
 * authorises `member.invite` first.
 */
export async function teamEmails(ctx: WorkspaceContext): Promise<string[]> {
  const members = (await getWorkspaces().listMembers(ctx)).filter(onTeam);
  const users = await getIdentity().getUsers(
    members.map((m) => m.userId),
    ctx,
  );
  return [...users.values()].map((user) => user.email.trim().toLowerCase());
}

/** "Add people" (AIV-P2-209), for the owner and admins only (`member.invite`; anyone else gets `ForbiddenError`, the 403 page). */
export async function loadAddPeople(ctx: WorkspaceContext): Promise<AddPeopleData> {
  const workspaces = getWorkspaces();
  await workspaces.authorize(ctx, 'member.invite');
  const workspace = await workspaces.getWorkspace(ctx);
  if (!workspace) throw new Error('active workspace not found');
  const seats = await featureState(ctx, 'core.members');
  return {
    jobs: (await getJobs().listJobs(ctx)).map((j) => ({ value: j.id, label: j.title })),
    clients:
      workspace.type === 'agency'
        ? (await workspaces.listClients(ctx)).filter((c) => !c.archivedAt).map((c) => ({ value: c.id, label: c.name }))
        : null,
    days: (await workspaces.getSettings(ctx)).invitationDays,
    places:
      typeof seats.used === 'number' && typeof seats.limit === 'number'
        ? { used: seats.used, limit: seats.limit }
        : null,
    onTeam: await teamEmails(ctx),
  };
}
