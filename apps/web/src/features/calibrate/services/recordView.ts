'use server';

import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { ZodError } from 'zod';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { getAssessment } from '@/server/assessment';
import { inActiveWorkspace } from '@/server/workspace';
import { recordSchema, type RecordResult } from '../domain/calibrate.ts';

/**
 * Records the member's view of one of the six (AIV-P2-071): admins, recruiters and the hiring owner granted the job
 * (`calibration.record`, checked again by assessment); anyone else gets the 403 page. The origin is always the person's:
 * this page drafts nothing. A view changes no score, rank or stage. Logs ids and error names only, never the reason.
 */
export async function recordView(input: unknown): Promise<RecordResult> {
  const parsed = recordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  let result;
  try {
    result = await inActiveWorkspace((ctx) => getAssessment().recordView(ctx, { ...parsed.data, origin: 'person' }));
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    // A view with no reason, or a reason too long, is the page's to correct; the issue names the field only.
    if (error instanceof ZodError) return { ok: false, error: 'invalid' };
    log.error(
      { area: 'calibrate', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'view not recorded',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  log.info({ area: 'calibrate', calibrationId: parsed.data.calibrationId, view: parsed.data.view }, 'view recorded');
  // The stage line in the job header and the summary read the new counts.
  revalidatePath('/app', 'layout');
  return { ok: true };
}
