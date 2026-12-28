'use server';

import type { NewModelChange } from '@credalent/ops';
import { revalidatePath } from 'next/cache';
import { addModelChange, correctModelChange, platformOperator, previewModelChange } from '@/server/operator';
import { correctionSchema, newModelChangeSchema, type ModelChangeResult } from '../domain/modelChanges.ts';

// AIV-P5-073: an operator writes the scoring model change log. Operators whose role may run quality work only: anyone
// else gets a 403 and nothing changes. A refusal is answered as its code; the operator comes from the session.

export async function previewModelChangeEntry(input: NewModelChange): Promise<ModelChangeResult> {
  await platformOperator('quality.run');
  return previewModelChange(newModelChangeSchema.parse(input));
}

export async function addModelChangeEntry(input: NewModelChange): Promise<ModelChangeResult> {
  await platformOperator('quality.run');
  const result = await addModelChange(newModelChangeSchema.parse(input));
  if (!result.refused) revalidatePath('/ops/quality');
  return result;
}

export async function correctModelChangeEntry(input: {
  id: string;
  sentence: string;
  reason: string;
}): Promise<ModelChangeResult> {
  await platformOperator('quality.run');
  const { id, ...correction } = correctionSchema.parse(input);
  const result = await correctModelChange(id, correction);
  if (!result.refused) revalidatePath('/ops/quality');
  return result;
}
