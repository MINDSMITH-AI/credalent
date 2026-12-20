'use server';

import { IntakeError } from '@credalent/intake';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getIntake } from '@/server/intake';
import { inActiveWorkspace } from '@/server/workspace';
import { setFactsInputSchema, type FactsResult } from '../domain/practicalFacts.ts';

// AIV-P2-163: "Add practical facts" / "Edit practical facts" on the profile, in the active workspace. Intake authorises
// the application's job (admins and recruiters; a hiring owner or interviewer is refused, 403) and audits last with the
// changed fields' names. Logs opaque ids and error names only: never a value (AGENTS.md 1.2), which travels in the
// action's body, never the URL.

/** Saves the facts as the recruiter's. A refused value names the field and its message key, never the value. */
export async function setPracticalFacts(input: unknown): Promise<FactsResult> {
  const parsed = setFactsInputSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: 'invalid', field: issue?.path.join('.') ?? '', message: issue?.message ?? '' };
  }
  const { applicationId, facts } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace((ctx) => getIntake().setPracticalFacts(ctx, applicationId, facts, 'recruiter'));
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof IntakeError) notFound();
    log.error(
      { area: 'intake', applicationId, 'error.type': error instanceof Error ? error.name : 'unknown' },
      'practical facts write failed',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  revalidatePath('/app/candidates/[candidateId]', 'page');
  return { ok: true };
}
