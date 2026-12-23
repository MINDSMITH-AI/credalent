import type { Tx } from '@credalent/db/client';
import { apiKeyNameSchema } from '../domain/apiKey.ts';
import { sha256 } from '../domain/oauth.ts';

// Workspace API keys (AIV-P2-171), the link-token pattern: a random key shown once, stored as SHA-256 only. The caller
// authorises and audits; workspace and user ids come from the request context.

/** A live key as Settings lists it: never the key or its hash. */
export type ApiKey = { id: string; name: string; createdBy: string; createdAt: Date; lastUsedAt: Date | null };

export interface ApiKeyStore {
  insert(row: {
    id: string;
    workspaceId: string;
    name: string;
    createdBy: string;
    tokenHash: string;
    createdAt: Date;
  }): Promise<void>;
  /** Keys not revoked, oldest first. */
  list(workspaceId: string): Promise<ApiKey[]>;
  /** False when no live key of this workspace has the id. */
  revoke(workspaceId: string, id: string, at: Date): Promise<boolean>;
  /**
   * The live key with this hash, marked used; sets the transaction's `app.workspace_id` to its workspace, so row-level
   * security stays on. Null for an unknown or revoked key.
   */
  use(tokenHash: string, at: Date): Promise<{ keyId: string; workspaceId: string } | null>;
}

export function apiKeyUseCases(ports: {
  inTransaction<T>(work: (store: ApiKeyStore) => Promise<T>): Promise<T>;
  storeFor(tx: Tx): ApiKeyStore;
  newId(): string;
  newSecret(): string;
  now(): Date;
}) {
  return {
    async create(workspaceId: string, userId: string, name: string, within: { tx: Tx }) {
      const id = ports.newId();
      const key = ports.newSecret();
      await ports.storeFor(within.tx).insert({
        id,
        workspaceId,
        name: apiKeyNameSchema.parse(name),
        createdBy: userId,
        tokenHash: sha256(key),
        createdAt: ports.now(),
      });
      return { id, key };
    },
    list: (workspaceId: string, within: { tx: Tx }) => ports.storeFor(within.tx).list(workspaceId),
    revoke: (workspaceId: string, id: string, within: { tx: Tx }) =>
      ports.storeFor(within.tx).revoke(workspaceId, id, ports.now()),
    resolve: (key: string) => ports.inTransaction((store) => store.use(sha256(key), ports.now())),
  };
}
