import 'server-only';
import { maskEmail, personLabel } from '@credalent/identity';
import { invitationState, onTeam, type Group, type Role, type WorkspaceContext } from '@credalent/workspaces';
import { dayWord } from '@/features/ops/domain/team.ts';
import { getIdentity } from '@/server/auth';
import { clock } from '@/server/clock';
import { getJobs } from '@/server/jobs';
import { getWorkspaces, workspaceTimeZone } from '@/server/workspace';
import type { MemberRow, When } from '../domain/members.ts';

export type MembersData = {
  rows: MemberRow[];
  /** The workspace's name, for "Everyone who works in Meridian Talent". */
  workspace: string;
  /** The server's time and the workspace's zone the rows' days were said in. */
  now: Date;
  zone: string;
};

/**
 * The team list, for the owner and admins only (`member.invite`; anyone else gets `ForbiddenError`, the 403 page): the
 * members, paused ones too, with their job access, then invitations neither accepted nor revoked, each with who sent it. Only this
 * workspace's people: every read is in the context's transaction, under its tenant scope.
 */
export async function loadMembers(ctx: WorkspaceContext): Promise<MembersData> {
  const workspaces = getWorkspaces();
  await workspaces.authorize(ctx, 'member.invite');
  const workspace = await workspaces.getWorkspace(ctx);
  if (!workspace) throw new Error('active workspace not found');
  const jobs = await getJobs().listJobs(ctx);
  const allClients = workspace.type === 'agency' ? await workspaces.listClients(ctx) : [];
  const names = new Map<string, string>([
    ...jobs.map((j) => [j.id, j.title] as const),
    ...allClients.map((c) => [c.id, c.name] as const),
  ]);
  const access = (jobIds: string[], clientIds: string[]) =>
    [...jobIds, ...clientIds].map((id) => names.get(id)).filter((n) => n !== undefined);
  const grants = await workspaces.listJobGrants(ctx);
  const groups = await workspaces.listGroups(ctx);
  /** The groups that narrow a recruiter, by name; the owner and admins see everything whatever group they are in. */
  const groupNames = (role: Role, mine: (group: Group) => boolean) =>
    role === 'recruiter' ? groups.filter(mine).map((group) => group.name) : [];
  const members = (await workspaces.listMembers(ctx)).filter(onTeam);
  const invitations = await workspaces.listInvitations(ctx);
  // Every read in the context's transaction: a second pooled connection while it is held can exhaust the pool.
  const people = await getIdentity().getUsers(
    [...members.map((m) => m.userId), ...invitations.map((i) => i.invitedBy)],
    ctx,
  );
  const now = clock();
  const zone = await workspaceTimeZone(ctx);
  const memberRows = members.map((m): MemberRow => {
    const user = people.get(m.userId);
    const own = grants.filter((g) => g.userId === m.userId);
    const jobIds = own.flatMap((g) => (g.jobId ? [g.jobId] : []));
    const clientIds = own.flatMap((g) => (g.clientId ? [g.clientId] : []));
    return {
      id: m.userId,
      kind: 'member',
      name: user ? personLabel(user) : null,
      email: user?.email ?? '',
      label: user ? personLabel(user) : '',
      role: m.role,
      jobIds,
      clientIds,
      access: [...access(jobIds, clientIds), ...groupNames(m.role, (g) => g.memberUserIds.includes(m.userId))],
      status: m.status === 'paused' ? 'paused' : 'active',
      self: m.userId === ctx.userId,
      lastActive: null,
      invited: null,
    };
  });
  const invitationRows = invitations.map((i): MemberRow => {
    const inviter = people.get(i.invitedBy);
    return {
      id: i.id,
      kind: 'invitation',
      name: i.name,
      email: i.email,
      label: i.name?.trim() || maskEmail(i.email),
      role: i.role,
      jobIds: i.jobIds,
      clientIds: i.clientIds,
      access: [...access(i.jobIds, i.clientIds), ...groupNames(i.role, (g) => g.id === i.groupId)],
      status: invitationState(i, now) === 'expired' ? 'expired' : 'invited',
      self: false,
      lastActive: null,
      invited: {
        byYou: i.invitedBy === ctx.userId,
        by: inviter ? personLabel(inviter) : null,
        at: { at: i.createdAt, day: dayWord(i.createdAt, now, zone) },
      },
    };
  });
  return {
    rows: [...memberRows, ...invitationRows],
    workspace: workspace.name,
    now,
    zone,
  };
}

/**
 * The rows with when each member was last here (AIV-P2-201's `last_active_at`). Called after the workspace context has
 * closed: identity reads it on a connection of its own, which must not be taken while the context holds one.
 */
export async function withLastActive({ rows, now, zone }: Pick<MembersData, 'rows' | 'now' | 'zone'>) {
  const active = await getIdentity().lastActive(rows.filter((row) => row.kind === 'member').map((row) => row.id));
  return rows.map((row): MemberRow => {
    const at = row.kind === 'member' ? active.get(row.id) : undefined;
    return at ? { ...row, lastActive: { at, day: dayWord(at, now, zone) } satisfies When } : row;
  });
}
