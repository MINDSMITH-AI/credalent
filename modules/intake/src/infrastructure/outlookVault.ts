import { createHmac, timingSafeEqual } from 'node:crypto';
import { createVault, deriveKey } from '@credalent/db/vault';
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

/**
 * The `clientState` of one job's Graph subscription (AIV-P2-175, ADR-034 point 8): an HMAC of the ids in the
 * notification address, under a key of its own. Graph signs no body, so this is what proves a notification.
 */
export function createOutlookWebhookSecret(base64Key: string) {
  const key = deriveKey(base64Key, 'credalent outlook webhook v1');
  const of = (workspaceId: string, jobId: string) =>
    createHmac('sha256', key).update(`${workspaceId}:${jobId}`).digest('base64url');
  return {
    of,
    /** Constant time, so a wrong guess says nothing about the right one. */
    matches(workspaceId: string, jobId: string, candidate: string) {
      const expected = Buffer.from(of(workspaceId, jobId));
      const given = Buffer.from(candidate);
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
  };
}
