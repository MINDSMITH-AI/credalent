'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  approveDeletionRequest,
  closeDeletionRequest,
  markDeletionRequest,
  platformOperator,
  rerunErasure,
} from '@/server/operator';
import {
  closeDeletionSchema,
  markDeletionSchema,
  type CloseDeletionRequest,
  type ErasureStart,
  type MarkDeletionRequest,
} from '../domain/privacy.ts';

/** Sets where a deletion request stands (AIV-P1-404). Operators only; the operator comes from the session. */
export async function markDeletion(input: MarkDeletionRequest): Promise<'marked' | 'erasing' | 'not_erased'> {
  await platformOperator('privacy.handle');
  const result = await markDeletionRequest(markDeletionSchema.parse(input));
  revalidatePath('/ops/privacy');
  return result;
}

/** Closes a deletion request without erasing anything (AIV-P5-086). */
export async function closeDeletion(input: CloseDeletionRequest): Promise<void> {
  await platformOperator('privacy.handle');
  await closeDeletionRequest(closeDeletionSchema.parse(input));
  revalidatePath('/ops/privacy');
}

/** Approves a deletion request, which starts the erasure in each of its workspaces (AIV-P5-086). */
export async function approveDeletion(requestId: string): Promise<ErasureStart> {
  await platformOperator('privacy.handle');
  const result = await approveDeletionRequest(z.uuid().parse(requestId));
  // Not for `gone`: the new row would drop the card that says so; it refreshes when it is closed.
  if (result !== 'gone') revalidatePath('/ops/privacy');
  return result;
}

/** Runs a stuck erasure again (AIV-P5-085). */
export async function rerunDeletion(requestId: string): Promise<ErasureStart> {
  await platformOperator('privacy.handle');
  const result = await rerunErasure(z.uuid().parse(requestId));
  // Not for `gone`: the new row would drop the card that says so; it refreshes when it is closed.
  if (result !== 'gone') revalidatePath('/ops/privacy');
  return result;
}
