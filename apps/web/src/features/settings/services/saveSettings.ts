'use server';

import { settingsPatchSchema, type SettingsPatch, type WorkspaceSettings } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden } from 'next/navigation';
import { refusedToNoAccess } from '@/server/noAccess';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';

/**
 * "Save defaults" and "Save timings" (AIV-P1-052, AIV-P1-108): validates the section's values against the workspaces
 * module's bounds (AGENTS.md 3.7), then saves only those in the active workspace, so one section never overwrites
 * another. Admins only: `updateSettings` authorises `workspace.settings`; anyone else is sent to the 403 page
 * (AIV-P1-301), as the form's rejection never reaches the 403 boundary. Each changed value is audited by the module.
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
  if (!result) forbidden();
  revalidatePath('/app/settings');
  return result.value;
}
