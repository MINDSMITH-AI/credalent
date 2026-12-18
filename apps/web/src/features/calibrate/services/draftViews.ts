'use server';

import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getAssessment } from '@/server/assessment';
import { inActiveWorkspace, workspaceSteps } from '@/server/workspace';
import type { DraftOutcome } from '../domain/draft.ts';

/**
 * "Calibrate with AI" (AIV-P2-142): the six drafted views for the person asking, one model call per candidate, so the
 * workspace's AI allowance is spent only when they ask. It starts the job's calibration if none is, as Calibrate's page does. Assessment authorises the job first (`calibration.record`:
 * an interviewer or a job not granted gets the 403 page, and no model is asked). Nothing is stored: the drafts go to
 * the preview, and only "Confirm all" stores views. Logs ids and counts, never a view's reason or a name.
 */
// Assessment reads in one short transaction and asks the models with none open (AIV-P1-169).
export async function draftViews(jobId: unknown): Promise<DraftOutcome> {
  const parsed = z.uuid().safeParse(jobId);
  if (!parsed.success) return { status: 'failed' };
  try {
    // Asking is the start: Ranking offers the button before anyone opened Calibrate. Idempotent; same policy as recording.
    await inActiveWorkspace((ctx) => getAssessment().startCalibration(ctx, parsed.data));
    const outcome = await getAssessment().draftCalibration(workspaceSteps(), parsed.data);
    if (outcome?.status !== 'drafted') return { status: 'failed' };
    log.info(
      {
        area: 'calibrate',
        calibrationId: outcome.calibrationId,
        'credalent.calibrate.drafted': outcome.drafts.filter((d) => d.draft).length,
      },
      'views drafted',
    );
    return { status: 'drafted', calibrationId: outcome.calibrationId, drafts: outcome.drafts };
  } catch (error) {
    unstable_rethrow(error);
    log.warn({ area: 'calibrate', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'views not drafted');
    return { status: 'failed' };
  }
}
