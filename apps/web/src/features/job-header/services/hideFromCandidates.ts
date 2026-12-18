'use server';

import { JobError } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { hideSchema, type HideResult } from '../domain/applyLink.ts';

/**
 * "Hide from candidates" in the job header's popover (AIV-P1-669): admins and recruiters (`job.publish`, checked by the
 * jobs module, which audits `job.hidden` or `job.shown`); anyone else gets the 403 page, a job outside the workspace the
 * 404. The job's link keeps working while it is hidden.
 */
export async function setHiddenFromCandidates(input: unknown): Promise<HideResult> {
  const parsed = hideSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { jobId, hidden } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace((ctx) => (hidden ? getJobs().hideJob(ctx, jobId) : getJobs().showJob(ctx, jobId)));
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof JobError && error.code === 'not_found') notFound();
    if (error instanceof JobError && error.code === 'names_client') return { ok: false, error: 'namesClient' };
    log.error(
      { area: 'job-header', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'job hide or show failed',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  revalidatePath(`/app/jobs/${jobId}`, 'layout');
  revalidatePath('/app/jobs');
  return { ok: true };
}
