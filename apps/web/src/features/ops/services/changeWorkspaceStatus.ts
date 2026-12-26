'use server';

import { revalidatePath } from 'next/cache';
import { applyStatusChange, platformOperator } from '@/server/operator';
import { statusChangeSchema, workspaceHref, type StatusChangeRequest } from '../domain/workspaces.ts';

/**
 * Suspends or reactivates a workspace with the operator's reason (AIV-P2-037). Operators only: anyone else gets a 403
 * and nothing changes. The reason is checked here again, whatever the browser allowed. `waiting`: the operator's role
 * needs a second person for this change (suspending, ADR-029 point 6), so it was only asked for and nothing changed.
 */
export async function changeWorkspaceStatus(input: StatusChangeRequest): Promise<{ waiting: boolean }> {
  await platformOperator('workspaces.view');
  const { workspaceId, change, reason } = statusChangeSchema.parse(input);
  const outcome = await applyStatusChange(workspaceId, change, reason);
  revalidatePath(workspaceHref(workspaceId));
  return { waiting: outcome === 'waiting' };
}
