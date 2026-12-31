import 'server-only';
import { personLabel } from '@credalent/identity';
import { companyDomain, type WorkspaceContext } from '@credalent/workspaces';
import { dayWord } from '@/features/ops/domain/team.ts';
import { getIdentity } from '@/server/auth';
import { clock } from '@/server/clock';
import { getJobs } from '@/server/jobs';
import { getWorkspaces, workspaceTimeZone } from '@/server/workspace';
import type { JoinFacts } from '../domain/join.ts';

/**
 * "Let colleagues join by themselves" for the owner and admins only (`member.invite` in the module; anyone else gets
 * `ForbiddenError`, the 403 page). Every read is in the context's transaction.
 */
export async function loadJoin(ctx: WorkspaceContext): Promise<JoinFacts> {
  const workspaces = getWorkspaces();
  const { domain, requests } = await workspaces.getJoin(ctx);
  const people = await getIdentity().getUsers([ctx.userId, ...requests.map((r) => r.userId)], ctx);
  const own = people.get(ctx.userId);
  const [now, zone] = [clock(), await workspaceTimeZone(ctx)];
  const asked = requests.length > 0;
  const agency = asked && (await workspaces.getWorkspace(ctx))?.type === 'agency';
  return {
    on: domain !== null,
    domain: domain ?? (own ? companyDomain(own.email) : null),
    requests: requests.flatMap(({ id, userId, askedAt, before }) => {
      const user = people.get(userId);
      // Someone whose account is gone cannot be added.
      if (!user) return [];
      const when = { at: askedAt, day: dayWord(askedAt, now, zone) };
      return [{ id, name: user.displayName, email: user.email, label: personLabel(user), asked: when, before }];
    }),
    jobs: asked
      ? (await getJobs().listJobs(ctx))
          .filter((j) => j.stage !== 'closed')
          .map((j) => ({ value: j.id, label: j.title }))
      : [],
    clients: agency
      ? (await workspaces.listClients(ctx)).filter((c) => !c.archivedAt).map((c) => ({ value: c.id, label: c.name }))
      : null,
  };
}
