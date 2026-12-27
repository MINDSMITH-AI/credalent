'use server';

import { revalidatePath } from 'next/cache';
import { handleRoleRequest, platformOperator, refuseRoleRequest } from '@/server/operator';
import { declineSchema, handleSchema } from '../domain/roleRequests.ts';

// AIV-P5-016: an operator works through a website role request. Operators only: anyone else gets a 403 and nothing
// changes. The id and the note are checked again here; the operator comes from the session (server/operator), never from
// the caller.

export async function markRoleRequestHandled(input: { id: string }): Promise<void> {
  await platformOperator('role_requests.answer');
  await handleRoleRequest(handleSchema.parse(input).id);
  revalidatePath('/ops/requests');
}

export async function declineRoleRequest(input: { id: string; note: string }): Promise<void> {
  await platformOperator('role_requests.answer');
  const { id, note } = declineSchema.parse(input);
  await refuseRoleRequest(id, note);
  revalidatePath('/ops/requests');
}
