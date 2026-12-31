import 'server-only';
import { personLabel } from '@credalent/identity';
import { isAdmin, LEADER_ADDS, type WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { getJobs } from '@/server/jobs';
import { getWorkspaces } from '@/server/workspace';
import type { GroupsData } from '../domain/groups.ts';

/**
 * The groups page (AIV-P2-216): every group for the owner and admins, a leader's own for a leader. `listGroups` refuses
 * anyone else (`ForbiddenError`, the 403 page), before anything is read. Every read is in the context's transaction, so
 * a leader's jobs are the ones they see. People are named by their display name, else a masked email, never the address.
 */
export async function loadGroups(ctx: WorkspaceContext): Promise<GroupsData> {
  const workspaces = getWorkspaces();
  const groups = await workspaces.listGroups(ctx);
  const manages = isAdmin(ctx.role);
  const agency = (await workspaces.getWorkspace(ctx))?.type === 'agency';
  const jobs = await getJobs().listJobs(ctx);
  const clients = agency ? await workspaces.listClients(ctx) : [];
  const members = (await workspaces.listMembers(ctx)).filter((m) => m.status === 'active' || m.status === 'paused');
  const users = await getIdentity().getUsers(
    members.map((m) => m.userId),
    ctx,
  );
  const person = (userId: string) => {
    const user = users.get(userId);
    return { value: userId, label: user ? personLabel(user) : '' };
  };
  const counts = await workspaces.groupCounts(ctx);
  // Whole titles and names only: an id a leader cannot see (a job hidden from them) is left out.
  const names = agency
    ? clients.map((c) => ({ value: c.id, label: c.name, open: !c.archivedAt }))
    : jobs.map((j) => ({ value: j.id, label: j.title, open: j.stage !== 'closed' }));
  const taken = new Set(groups.flatMap((g) => [...g.clientIds, ...g.jobIds]));
  const option = ({ value, label }: (typeof names)[number]) => ({ value, label });
  return {
    manages,
    agency,
    groups: groups.map((group) => ({
      id: group.id,
      name: group.name,
      leader: group.leaderUserId ? person(group.leaderUserId) : null,
      people: group.memberUserIds.map(person),
      targets: names.filter((n) => group.clientIds.includes(n.value) || group.jobIds.includes(n.value)).map(option),
      jobs: jobs
        .filter(
          (j) =>
            j.stage !== 'closed' &&
            (group.jobIds.includes(j.id) || (j.clientId !== null && group.clientIds.includes(j.clientId))),
        )
        .map((j) => j.title),
    })),
    people: members
      .filter((m) => m.status === 'active' && (manages || LEADER_ADDS.includes(m.role)))
      .map((m) => ({ ...person(m.userId), role: m.role, groups: counts.get(m.userId) ?? 0 })),
    free: manages ? names.filter((n) => n.open && !taken.has(n.value)).map(option) : [],
    noTargets: !names.some((n) => n.open),
  };
}
