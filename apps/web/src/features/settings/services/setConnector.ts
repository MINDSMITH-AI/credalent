'use server';

import type { FeatureLock } from '@/features/shell/domain/featureLock.ts';
import { featureLock } from '@/server/features';
import { connectorChangeSchema } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { getWorkspaces, workspaceAction } from '@/server/workspace';

/**
 * "Turn on" or "Turn off" ChatGPT and Claude (AIV-P1-227): admins only (`workspace.settings`; anyone else gets the 403
 * page, and the module checks again). The reason is required and is the audit note. Returns whether it is now on.
 */
export const setConnector = workspaceAction(
  'workspace.settings',
  async (ctx, input): Promise<boolean | FeatureLock> => {
    // AIV-P5-070: only turning it on is gated (its own key, never `api.access`); turning it off always works.
    const lock = input.enabled ? await featureLock(ctx, 'api.connector') : null;
    if (lock) return lock;
    const { connectorEnabled } = await getWorkspaces().setConnector(ctx, input);
    revalidatePath('/app/settings');
    return connectorEnabled;
  },
  { input: connectorChangeSchema },
);
