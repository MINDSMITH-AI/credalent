'use server';

import { EvidenceError } from '@credalent/evidence';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { getEvidence } from '@/server/evidence';
import { inActiveWorkspace } from '@/server/workspace';
import { referenceSchema, referenceError, type ReferenceError } from '../domain/references.ts';

export async function recordReference(input: unknown): Promise<ReferenceError | null> {
  const parsed = referenceSchema(new Date().toISOString().slice(0, 10)).safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return issue?.path[0] === 'calledRole' ? 'reference_role' : referenceError(issue?.message);
  }
  try {
    const result = await inActiveWorkspace((ctx) => getEvidence().recordReferenceCall(ctx, parsed.data));
    if (!result) forbidden();
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    return error instanceof EvidenceError ? referenceError(error.code) : 'failed';
  }
  revalidatePath('/app/candidates/[candidateId]', 'page');
  return null;
}
