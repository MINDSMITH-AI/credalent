'use server';

import type { FeatureLock } from '@/features/shell/domain/featureLock.ts';
import { featureLock } from '@/server/features';
import { apiKeyNameSchema } from '@credalent/identity';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getApiKeys } from '@/server/apiKeys';
import { getAudit } from '@/server/operator';
import { workspaceAction } from '@/server/workspace';

// AIV-P2-171: creating and revoking workspace API keys, admins only (`workspace.settings`). The audit entry is last and
// names the key by its opaque id: never the key, its hash or the typed name.

/** Returns the new key, this once. */
export const createApiKey = workspaceAction(
  'workspace.settings',
  async (ctx, { name }): Promise<string | FeatureLock> => {
    // AIV-P5-070: a key is new API access; revoking one is never gated.
    const lock = await featureLock(ctx, 'api.access');
    if (lock) return lock;
    const { id, key } = await getApiKeys().create(ctx.workspaceId, ctx.userId, name, ctx);
    revalidatePath('/app/settings');
    await getAudit().record(
      { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
      { action: 'api_key.created', subject: { type: 'api_key', id } },
    );
    return key;
  },
  { input: z.object({ name: apiKeyNameSchema }) },
);

/** Another workspace's key, or one already revoked, is refused with the 403 page and nothing is written. */
export const revokeApiKey = workspaceAction(
  'workspace.settings',
  async (ctx, { keyId }): Promise<void> => {
    if (!(await getApiKeys().revoke(ctx.workspaceId, keyId, ctx))) throw new ForbiddenError();
    revalidatePath('/app/settings');
    await getAudit().record(
      { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
      { action: 'api_key.revoked', subject: { type: 'api_key', id: keyId } },
    );
  },
  { input: z.object({ keyId: z.uuid() }) },
);
