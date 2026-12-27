import 'server-only';
import { listPlaces, listRole, type WorkspaceContext } from '@credalent/workspaces';
import { createTeamImport, type TeamImportContract } from '@credalent/workspaces/composition';
import { getIdentity } from '@/server/auth';
import { clock } from '@/server/clock';
import { featureState } from '@/server/features';
import { getWorkspaces } from '@/server/workspace';
import type { TeamImportData } from '../domain/teamImport.ts';

/** The plan's places and how many are used; null where nothing is limited (the pilot). */
async function seats(ctx: WorkspaceContext, options?: { claim: true }) {
  const { lock, used, limit } = await featureState(ctx, 'core.members', options);
  if (typeof limit === 'number' && used !== undefined) return { limit, used };
  return lock ? { limit: 0, used: 0 } : null;
}

let teamImport: TeamImportContract | undefined;
export const getTeamImport = (): TeamImportContract =>
  (teamImport ??= createTeamImport({
    workspaces: getWorkspaces(),
    emailsOf: async (ctx, userIds) => [...(await getIdentity().getUsers(userIds, ctx)).values()].map((u) => u.email),
    placesFree: async (ctx, options) => {
      const held = await seats(ctx, options);
      return held && Math.max(0, held.limit - held.used);
    },
    now: clock,
  }));

/** The list being checked, and what it does to the places. The owner and admins only (`member.invite`). */
export async function loadTeamImport(ctx: WorkspaceContext): Promise<TeamImportData> {
  // Authorises before anything is read.
  const list = await getTeamImport().read(ctx);
  const held = await seats(ctx);
  const ready = list?.rows.filter((row) => row.problem === null && !row.waiting).length ?? 0;
  return {
    list: list && {
      id: list.id,
      fileName: list.fileName,
      sending: list.sending,
      sentTotal: list.sentTotal,
      sentCount: list.sentCount,
      asked: list.askedPlaces !== null,
      rows: list.rows.map(({ role, ...row }, i) => ({ ...row, position: i + 1, role: listRole(role), roleText: role })),
    },
    places: held && { ...held, ...listPlaces(ready, Math.max(0, held.limit - held.used)) },
  };
}
