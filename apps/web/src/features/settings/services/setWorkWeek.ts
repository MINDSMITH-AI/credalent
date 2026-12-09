'use server';

import { workWeekChangeSchema, type WorkWeek } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { getWorkspaces, workspaceAction } from '@/server/workspace';

/**
 * Changes the days the Interviews grid shows (AIV-P1-354): admins only (`workspace.settings`; anyone else gets the 403
 * page, and the module checks again). The reason is required and is the audit note. Returns the week now in force.
 */
export const setWorkWeek = workspaceAction(
  'workspace.settings',
  async (ctx, input): Promise<WorkWeek> => {
    const { workWeek } = await getWorkspaces().setWorkWeek(ctx, input);
    revalidatePath('/app/settings');
    revalidatePath('/app/interviews');
    return workWeek;
  },
  { input: workWeekChangeSchema },
);
