import type { Tx } from '@credalent/db/client';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { ApiKeyStore } from '../application/apiKeys.ts';
import { apiKey } from './schema.ts';

// The workspace filter of each call, beside the table's row-level security (AGENTS.md 1.4).
const live = (workspaceId: string, id?: string) =>
  and(eq(apiKey.workspaceId, workspaceId), isNull(apiKey.revokedAt), id ? eq(apiKey.id, id) : undefined);

export function apiKeyStore(tx: Tx): ApiKeyStore {
  return {
    async insert(row) {
      await tx.insert(apiKey).values(row);
    },
    list: (workspaceId) =>
      tx
        .select({
          id: apiKey.id,
          name: apiKey.name,
          createdBy: apiKey.createdBy,
          createdAt: apiKey.createdAt,
          lastUsedAt: apiKey.lastUsedAt,
        })
        .from(apiKey)
        .where(live(workspaceId))
        .orderBy(asc(apiKey.createdAt), asc(apiKey.id)),
    async revoke(workspaceId, id, at) {
      const rows = await tx
        .update(apiKey)
        .set({ revokedAt: at })
        .where(live(workspaceId, id))
        .returning({ id: apiKey.id });
      return rows.length > 0;
    },
    async use(tokenHash, at) {
      await tx.execute(sql`select set_config('app.api_key_hash', ${tokenHash}, true)`);
      const [found] = await tx
        .select({ id: apiKey.id, workspaceId: apiKey.workspaceId })
        .from(apiKey)
        .where(eq(apiKey.tokenHash, tokenHash));
      if (!found) return null;
      await tx.execute(sql`select set_config('app.workspace_id', ${found.workspaceId}, true)`);
      // The one revoked check, in the write itself, so a revocation committed meanwhile still refuses.
      const [used] = await tx
        .update(apiKey)
        .set({ lastUsedAt: at })
        .where(live(found.workspaceId, found.id))
        .returning({ keyId: apiKey.id, workspaceId: apiKey.workspaceId });
      return used ?? null;
    },
  };
}
