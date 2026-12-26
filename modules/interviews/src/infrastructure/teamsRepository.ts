import type { Tx } from '@credalent/db/client';
import { and, eq } from 'drizzle-orm';
import type { TeamsStore } from '../application/teams.ts';
import { teamsConnections } from './schema.ts';

const own = (workspaceId: string, userId: string) =>
  and(eq(teamsConnections.workspaceId, workspaceId), eq(teamsConnections.userId, userId));

/** Microsoft Teams connections (AIV-P1-198) over a workspace-scoped transaction: the workspace filter, then row-level security. */
export function teamsStore(tx: Tx): TeamsStore {
  return {
    async find(workspaceId, userId) {
      const [row] = await tx.select().from(teamsConnections).where(own(workspaceId, userId));
      return row ?? null;
    },
    async inTenant(workspaceId, tenantId) {
      return tx
        .select({ userId: teamsConnections.userId, objectId: teamsConnections.objectId })
        .from(teamsConnections)
        .where(and(eq(teamsConnections.workspaceId, workspaceId), eq(teamsConnections.tenantId, tenantId)))
        .orderBy(teamsConnections.connectedAt);
    },
    async save(connection) {
      await tx
        .insert(teamsConnections)
        .values(connection)
        .onConflictDoUpdate({ target: [teamsConnections.workspaceId, teamsConnections.userId], set: connection });
    },
    async renew(workspaceId, userId, from, to) {
      await tx
        .update(teamsConnections)
        .set({ sealedRefreshToken: to })
        .where(and(own(workspaceId, userId), eq(teamsConnections.sealedRefreshToken, from)));
    },
    async remove(workspaceId, userId, sealed) {
      const removed = await tx
        .delete(teamsConnections)
        .where(and(own(workspaceId, userId), sealed ? eq(teamsConnections.sealedRefreshToken, sealed) : undefined))
        .returning({ userId: teamsConnections.userId });
      return removed.length > 0;
    },
  };
}
