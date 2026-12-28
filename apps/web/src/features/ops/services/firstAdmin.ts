'use server';

import { revalidatePath } from 'next/cache';
import { changeFirstAdminAddress, platformOperator, resendFirstAdminInvitation } from '@/server/operator';
import { changeFirstAdminSchema, resendFirstAdminSchema, type FirstAdminResult } from '../domain/firstAdmin.ts';

// "Send again" and "Change address" for a workspace nobody has joined (AIV-P5-084). Each checks the policy (the roles
// that set up workspaces; a 403 for anyone else), validates its input and calls server/operator, which checks it again.
// Revalidated whatever happened, so the page shows the invitation as it now is.

/** A new link to the same address. */
export async function resendFirstAdminAction(input: unknown): Promise<FirstAdminResult> {
  await platformOperator('workspaces.set_up');
  const { workspaceId, invitationId, seen } = resendFirstAdminSchema.parse(input);
  const result = await resendFirstAdminInvitation({ workspaceId, invitationId, seen: new Date(seen) });
  revalidatePath(`/ops/workspaces/${workspaceId}`);
  return result;
}

/** The old invitation is taken back and a new one goes to the new address. */
export async function changeFirstAdminAction(input: unknown): Promise<FirstAdminResult> {
  await platformOperator('workspaces.set_up');
  const parsed = changeFirstAdminSchema.parse(input);
  const result = await changeFirstAdminAddress(parsed);
  revalidatePath(`/ops/workspaces/${parsed.workspaceId}`);
  return result;
}
