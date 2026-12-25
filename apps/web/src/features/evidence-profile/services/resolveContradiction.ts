'use server';

import { EvidenceError } from '@credalent/evidence';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getEvidence } from '@/server/evidence';
import { inActiveWorkspace } from '@/server/workspace';
import { resolveContradictionSchema, type ResolveContradictionResult } from '../domain/contradictions.ts';

/**
 * A person resolves a flagged contradiction (AIV-P2-063), in the active workspace. The evidence module authorises it
 * (`candidate.create`: admins and recruiters) and audits it last (`evidence.contradiction_resolved`: member, time,
 * reason). A hiring owner or interviewer gets the 403 page; another workspace's comparison is not found. Logs the
 * comparison id and error names only, never the reason or an excerpt (AGENTS.md 1.2).
 */
export async function resolveContradiction(input: unknown): Promise<ResolveContradictionResult> {
  const parsed = resolveContradictionSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { comparisonId, ...resolution } = parsed.data;
  try {
    const done = await inActiveWorkspace((ctx) => getEvidence().resolveContradiction(ctx, comparisonId, resolution));
    if (!done) forbidden();
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof EvidenceError && error.code === 'comparison_not_found') notFound();
    log.error(
      { area: 'evidence', comparisonId, 'error.type': error instanceof Error ? error.name : 'unknown' },
      'contradiction resolve failed',
    );
    return { ok: false };
  }
  log.info({ area: 'evidence', comparisonId }, 'contradiction resolved');
  revalidatePath('/app/candidates/[candidateId]', 'page');
  return { ok: true };
}
