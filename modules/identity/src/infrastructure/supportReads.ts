import type { Tx } from '@credalent/db/client';
import { apiKeyStore } from './apiKeyRepository.ts';

/** The workspace's live API keys for support (AIV-P5-083): names and dates, never a key or its hash. */
export const supportApiKeysAsSystem = async (tx: Tx, workspaceId: string) =>
  (await apiKeyStore(tx).list(workspaceId)).map(({ name, createdAt, lastUsedAt }) => ({ name, createdAt, lastUsedAt }));
