'use server';

import { revalidatePath } from 'next/cache';
import { markDeletionRequest, platformOperator } from '@/server/operator';
import { markDeletionSchema, type MarkDeletionRequest } from '../domain/privacy.ts';

/** Sets where a deletion request stands (AIV-P1-404). Operators only; the operator comes from the session. */
export async function markDeletion(input: MarkDeletionRequest): Promise<'marked' | 'erasing'> {
  await platformOperator('privacy.handle');
  const result = await markDeletionRequest(markDeletionSchema.parse(input));
  revalidatePath('/ops/privacy');
  return result;
}
