import { createVault } from '@credalent/db/vault';
import { z } from 'zod';
import type { OutlookState } from '../application/outlook.ts';

// The Outlook connection's secrets (AIV-P2-173): one key, Key Vault secret outlook-token-encryption-key, never the Teams
// one, so ending one connector's access by replacing its key leaves the other.

const stateSchema = z.strictObject({
  workspaceId: z.uuid(),
  userId: z.uuid(),
  challenge: z.string(),
  expiresAt: z.number(),
});

export const createOutlookVault = (base64Key: string) =>
  createVault<OutlookState>(
    base64Key,
    { seal: 'credalent outlook token seal v1', state: 'credalent outlook connect state v1' },
    stateSchema,
  );
