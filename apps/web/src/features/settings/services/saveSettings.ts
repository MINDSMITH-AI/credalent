'use server';

import { settingsPatchSchema, type SettingsPatch, type WorkspaceSettings } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { refusedToNoAccess } from '@/server/noAccess';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';

/**
 * "Save defaults" and "Save timings" (AIV-P1-052, AIV-P1-108): validates the section's values against the workspaces
 * module's bounds (AGENTS.md 3.7), then saves only those in the active workspace, so one section never overwrites
 * another. Admins only: `updateSettings` authorises `workspace.settings`; anyone else is sent to the 403 page
 * (AIV-P1-301), as a rejection the form awaits never reaches the 403 boundary. Each changed value is audited by the
 * module.
 */
export async function saveSettings(input: SettingsPatch): Promise<WorkspaceSettings> {
  const settings = settingsPatchSchema.parse(input);
  let result;
  try {
    result = await inActiveWorkspace((ctx) => getWorkspaces().updateSettings(ctx, settings));
  } catch (error) {
    refusedToNoAccess(error);
    throw error;
  }
  // No workspace: nothing to save into.
  if (!result) redirect(NO_ACCESS);
  revalidatePath('/app/settings');
  return result.value;
}
