import type { Tx } from '@credalent/db/client';
import { and, eq } from 'drizzle-orm';
import type { OutlookConnectionStore } from '../application/outlook.ts';
import { outlookConnection } from './schema.ts';

const own = (workspaceId: string, userId: string) =>
  and(eq(outlookConnection.workspaceId, workspaceId), eq(outlookConnection.userId, userId));

/** Outlook connections: the `workspace_id` filter beside the table's row-level security (ADR-005). */
export function outlookConnectionStore(tx: Tx): OutlookConnectionStore {
  return {
    async find(workspaceId, userId) {
      const [row] = await tx.select().from(outlookConnection).where(own(workspaceId, userId));
      return row ?? null;
    },
    async save(connection) {
      await tx
        .insert(outlookConnection)
        .values(connection)
        .onConflictDoUpdate({ target: [outlookConnection.workspaceId, outlookConnection.userId], set: connection });
    },
    async renew(workspaceId, userId, from, to) {
      await tx
        .update(outlookConnection)
        .set({ sealedRefreshToken: to })
        .where(and(own(workspaceId, userId), eq(outlookConnection.sealedRefreshToken, from)));
    },
    async remove(workspaceId, userId) {
      const removed = await tx
        .delete(outlookConnection)
        .where(own(workspaceId, userId))
        .returning({ userId: outlookConnection.userId });
      return removed.length > 0;
    },
  };
}
