import type { Tx } from '@credalent/db/client';
import { and, eq, isNull } from 'drizzle-orm';
import type { CredentialStore } from '../application/credentials.ts';
import { ISSUER_CONFIRMED, ISSUER_CONFIRMED_LIMIT } from '../domain/credentials.ts';
import { credential, item, source } from './schema.ts';

/** Recorded assessments and certificates over a workspace-scoped transaction; every method filters by `workspaceId`. */
export function credentialStore(tx: Tx): CredentialStore {
  return {
    async confirmed(workspaceId, sourceId) {
      // The source first: it exists before the first record does, so two first saves run one after the other.
      await tx
        .select({ id: source.id })
        .from(source)
        .where(and(eq(source.workspaceId, workspaceId), eq(source.id, sourceId)))
        .for('update');
      const [row] = await tx
        .select({ at: credential.confirmedAt })
        .from(credential)
        .where(and(eq(credential.workspaceId, workspaceId), eq(credential.sourceId, sourceId)))
        .for('update');
      return !!row?.at;
    },
    async save(row) {
      await tx
        .insert(credential)
        .values(row)
        .onConflictDoUpdate({ target: [credential.workspaceId, credential.sourceId], set: row });
    },
    async confirmSource(workspaceId, sourceId, at) {
      await tx
        .update(source)
        .set({ checkedAt: at, checkMethod: ISSUER_CONFIRMED })
        .where(and(eq(source.workspaceId, workspaceId), eq(source.id, sourceId)));
      // What was read from the file or page: the issuer's record now stands behind it. Mapped items follow at the re-map.
      await tx
        .update(item)
        .set({ provenance: 'submitted', limit: ISSUER_CONFIRMED_LIMIT })
        .where(and(eq(item.workspaceId, workspaceId), eq(item.sourceId, sourceId), isNull(item.mappingId)));
    },
  };
}
