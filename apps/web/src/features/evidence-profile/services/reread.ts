'use server';

import { EvidenceError } from '@credalent/evidence';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { getEvidence } from '@/server/evidence';
import { workspaceSteps } from '@/server/workspace';
import { rereadSchema, type PreviewResult, type RereadResult } from '../domain/reread.ts';

/**
 * A member who may not re-read gets the 403 page, and so does one whose workspace has no such application: it says
 * nothing of whether the candidate exists elsewhere. Logged by the error's name only.
 */
function refusal(error: unknown): { ok: false; error: 'refused' | 'failed' } {
  unstable_rethrow(error);
  if (error instanceof ForbiddenError) forbidden();
  if (error instanceof EvidenceError && error.code === 'not_found') forbidden();
  if (error instanceof EvidenceError) return { ok: false, error: 'refused' };
  log.error({ area: 'candidates', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'cv re-read failed');
  return { ok: false, error: 'failed' };
}

/** What "Re-read CV and links" would queue (AIV-P1-703), for its preview: counts only. Evidence authorises it; writes nothing. */
export async function previewReread(input: unknown): Promise<PreviewResult> {
  const parsed = rereadSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'failed' };
  try {
    const count = await workspaceSteps()((ctx) => getEvidence().planReread(ctx, parsed.data));
    return { ok: true, links: await count() };
  } catch (error) {
    return refusal(error);
  }
}

/**
 * "Re-read CV and links", confirmed (AIV-P1-703): evidence authorises, queues and audits it with the links counted here
 * again, never the browser's count. No candidate is released or assessed. Logs opaque ids and the outcome only.
 */
export async function rereadCv(input: unknown): Promise<RereadResult> {
  const parsed = rereadSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'failed' };
  let asked;
  try {
    const inWorkspace = workspaceSteps();
    const count = await inWorkspace((ctx) => getEvidence().planReread(ctx, parsed.data));
    const links = await count();
    asked = await inWorkspace((ctx) =>
      getEvidence().rereadCv(ctx, parsed.data, links === 'nothing_new' ? null : links),
    );
  } catch (error) {
    return refusal(error);
  }
  const { candidateId, jobId } = parsed.data;
  log.info({ area: 'candidates', code: asked ? 'reread' : 'nothing_new', candidateId, jobId }, 'cv re-read asked');
  if (asked) revalidatePath('/app', 'layout');
  return { ok: true, askedAt: asked?.askedAt.toISOString() ?? null };
}
