import 'server-only';
import { personLabel } from '@credalent/identity';
import type { WorkspaceContext } from '@credalent/workspaces';
import { dayWord } from '@/features/ops/domain/team.ts';
import { getIdentity } from '@/server/auth';
import { clock } from '@/server/clock';
import { getJobs } from '@/server/jobs';
import { getAudit } from '@/server/operator';
import { getWorkspaces, workspaceTimeZone } from '@/server/workspace';
import { workGroups, type PersonFacts } from '../domain/person.ts';
import { groupCovers } from './teamRules.ts';
import { openWorkOf } from './openWork.ts';

const LATELY = 5;

/**
 * One person's page (AIV-P2-212), for the owner and admins only (`member.invite`; anyone else gets `ForbiddenError`,
 * the 403 page); null for someone who is not on this workspace's team. Every read is in the context's transaction,
 * under its tenant scope: the audit entries are this workspace's alone. No work is read where nobody may remove them.
 */
export async function loadPerson(ctx: WorkspaceContext, userId: string): Promise<PersonFacts | null> {
  const workspaces = getWorkspaces();
  await workspaces.authorize(ctx, 'member.invite');
  const member = await workspaces.getTeamMember(ctx, userId);
  const workspace = member && (await workspaces.getWorkspace(ctx));
  if (!member || !workspace) return null;
  const self = userId === ctx.userId;
  const grants = (await workspaces.listJobGrants(ctx)).filter((g) => g.userId === userId);
  const jobs = await getJobs().listJobs(ctx);
  const clients = workspace.type === 'agency' ? await workspaces.listClients(ctx) : [];
  const groups =
    member.role === 'recruiter'
      ? (await workspaces.listGroups(ctx)).filter((group) => group.memberUserIds.includes(userId))
      : [];
  const chosen = new Map(
    (groups.length > 0 ? await workspaces.listJobChoices(ctx, userId) : []).map((c) => [c.jobId, c.choice]),
  );
  const others = (await workspaces.listMembers(ctx)).filter((m) => m.status === 'active' && m.userId !== userId);
  const users = await getIdentity().getUsers([userId, ...others.map((m) => m.userId)], ctx);
  const nameOf = (id: string) => {
    const user = users.get(id);
    return user ? personLabel(user) : '';
  };
  const removable = !self && member.role !== 'owner';
  const mayHold = removable ? await workspaces.whoMayHold(ctx) : () => false;
  const work = removable ? await openWorkOf(ctx, userId) : [];
  const { handOver } = await workspaces.getHandOver(ctx);
  const now = clock();
  const zone = await workspaceTimeZone(ctx);
  const user = users.get(userId);
  return {
    id: userId,
    name: user ? personLabel(user) : null,
    email: user?.email ?? '',
    label: nameOf(userId),
    role: member.role,
    status: member.status === 'paused' ? 'paused' : 'active',
    since: member.since,
    self,
    jobIds: grants.flatMap((g) => (g.jobId ? [g.jobId] : [])),
    clientIds: grants.flatMap((g) => (g.clientId ? [g.clientId] : [])),
    // Not a closed job, but one they already have stays ticked, so saving the others does not take it away.
    jobs: jobs
      .filter((j) => j.stage !== 'closed' || grants.some((g) => g.jobId === j.id))
      .map((j) => ({ value: j.id, label: j.title })),
    clients:
      workspace.type === 'agency'
        ? clients.filter((c) => !c.archivedAt).map((c) => ({ value: c.id, label: c.name }))
        : null,
    inGroups:
      groups.length === 0
        ? null
        : {
            names: groups.map((group) => group.name),
            rows: jobs
              .filter((j) => j.stage !== 'closed')
              .map((j) => ({
                id: j.id,
                title: j.title,
                client: clients.find((c) => c.id === j.clientId)?.name ?? null,
                choice: chosen.get(j.id) ?? (groupCovers(groups, j) ? 'work' : 'hidden'),
              })),
          },
    work: workGroups(
      work,
      others.map((m) => ({ value: m.userId, label: nameOf(m.userId) })),
      (id, item) => mayHold(id, item.kind, item.job),
    ),
    askedToOwn: handOver?.status === 'asked' && handOver.toUserId === userId,
    lately: (await getAudit().listByActor(ctx.workspaceId, userId, LATELY, ctx)).map(({ id, action, occurredAt }) => ({
      id,
      action,
      when: { at: occurredAt, day: dayWord(occurredAt, now, zone) },
    })),
  };
}
