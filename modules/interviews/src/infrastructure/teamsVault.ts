import { createVault } from '@credalent/db/vault';
import { z } from 'zod';
import type { TeamsVault } from '../application/teams.ts';

// The Teams connection's secrets (AIV-P1-198): Key Vault secret teams-token-encryption-key, sealed and signed by the
// shared vault (packages/db), under labels of its own.

const stateSchema = z.strictObject({
  purpose: z.enum(['connect', 'transcripts']),
  workspaceId: z.uuid(),
  userId: z.uuid(),
  challenge: z.string(),
  expiresAt: z.number(),
});

export const createTeamsVault = (base64Key: string): TeamsVault =>
  createVault(
    base64Key,
    { seal: 'credalent teams token seal v1', state: 'credalent teams connect state v1' },
    stateSchema,
  );
