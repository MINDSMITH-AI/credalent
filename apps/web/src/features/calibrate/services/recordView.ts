'use server';

import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { ZodError } from 'zod';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { getAssessment } from '@/server/assessment';
import { inActiveWorkspace } from '@/server/workspace';
import { confirmSchema, recordSchema, type RecordInput, type RecordResult } from '../domain/calibrate.ts';

/** Stores the views in one transaction, all or none. Logs ids, the views and error names only, never a reason. */
async function save(views: RecordInput[]): Promise<RecordResult> {
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      for (const view of views) await getAssessment().recordView(ctx, view);
      return true;
    });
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
  for (const { calibrationId, view } of views) log.info({ area: 'calibrate', calibrationId, view }, 'view recorded');
  return { ok: true };
}

/**
 * Records the member's view of one of the six (AIV-P2-071): admins, recruiters and the hiring owner granted the job
 * (`calibration.record`, checked again by assessment); anyone else gets the 403 page. A view changes no score, rank or
 * stage.
 */
export async function recordView(input: unknown): Promise<RecordResult> {
  const parsed = recordSchema.safeParse(input);
  return parsed.success ? save([parsed.data]) : { ok: false, error: 'invalid' };
}

/**
 * "Confirm all" on the AI drafts (AIV-P2-142): every view the person confirms, stored together with the person as
 * actor, each audited. Assessment sets each origin: `ai_draft` for a draft's own seal, unchanged, `person` otherwise.
 */
export async function confirmViews(input: unknown): Promise<RecordResult> {
  const parsed = confirmSchema.safeParse(input);
  return parsed.success ? save(parsed.data) : { ok: false, error: 'invalid' };
}
