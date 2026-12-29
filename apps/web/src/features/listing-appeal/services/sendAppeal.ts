'use server';

import { JobError } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getListingAppeals } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { sendAppealSchema, type SendAppealResult } from '../domain/appeal.ts';

/**
 * "Send appeal" (AIV-P5-062): members who may publish the job (`job.publish`, checked by the jobs module, which audits
 * `moderation.appealed`); anyone else gets the 403 page, a job outside the workspace the 404. Changes nothing on the
 * candidate site: an operator decides.
 */
export async function sendAppeal(input: unknown): Promise<SendAppealResult> {
  const parsed = sendAppealSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'failed' };
  let result;
  try {
    result = await inActiveWorkspace((ctx) => getListingAppeals().appeal(ctx, parsed.data));
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof JobError) {
      if (error.code === 'not_found') notFound();
      if (error.code === 'already_appealed' || error.code === 'appeal_window') return { ok: false, error: error.code };
    }
    // The error type only: a database error can quote the explanation (AGENTS.md 1.2).
    log.error(
      { area: 'listing-appeal', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'listing appeal failed',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  revalidatePath(`/app/jobs/${parsed.data.jobId}/appeal/${parsed.data.decisionId}`);
  return { ok: true };
}
