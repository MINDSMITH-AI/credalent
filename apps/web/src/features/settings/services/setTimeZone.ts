'use server';

import { timeZoneChangeSchema, type TimeZone } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { getWorkspaces, workspaceAction } from '@/server/workspace';

/**
 * Changes the zone every time in the workspace is shown in (AIV-P1-353): admins only (`workspace.settings`; anyone else
 * gets the 403 page, and the module checks again). The reason is required and is the audit note. Returns the zone now in force.
 */
export const setTimeZone = workspaceAction(
  'workspace.settings',
  async (ctx, input): Promise<TimeZone> => {
    const { timeZone } = await getWorkspaces().setTimeZone(ctx, input);
    // Every recruiter screen formats times in this zone.
    revalidatePath('/app', 'layout');
    return timeZone;
  },
  { input: timeZoneChangeSchema },
);
