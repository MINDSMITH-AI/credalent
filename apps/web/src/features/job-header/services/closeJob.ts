'use server';

import { JobError } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getDecisions } from '@/server/decisions';
import { getEvidence } from '@/server/evidence';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { closeJobSchema, type CloseJobResult } from '../domain/closeJob.ts';

/**
 * Closes or reopens a job from its header (AIV-P1-206): admins and recruiters on the job (`job.change_stage`); anyone
 * else gets the 403 page, a job outside the workspace the 404. The reason is the audit note. Nobody is contacted.
 * Closing also closes the job's open evidence requests and revokes its live client links (AIV-P1-478).
 */
export async function closeJob(input: unknown): Promise<CloseJobResult> {
  const parsed = closeJobSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { jobId, reopen, reason } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      if (reopen) return getJobs().reopenJob(ctx, jobId, reason);
      // Closing stops what still reaches people about the job (AIV-P1-478), in the same transaction: open evidence
      // requests close, so no reminder goes out, and live client links stop working. Each is audited by its module;
      // the job's own close is audited last. Reopening brings neither back. Interviews stay for a person to cancel.
      // shortcut: the job row is locked only by closeJob, after these loops, so a send committing in between leaves one
      // live link; take the job's lock first if pilots close jobs while sending. A candidate email held for "tomorrow"
      // still leaves; the worker re-checks the application, not the job.
      const evidence = getEvidence();
      for (const { id } of await evidence.listOpenRequests(ctx, jobId)) await evidence.closeRequest(ctx, id);
      const decisions = getDecisions();
      for (const pack of await decisions.listPacks(ctx, jobId))
        for (const share of await decisions.listShares(ctx, pack.id))
          if (share.state === 'active') await decisions.revokeShare(ctx, share.id);
      return getJobs().closeJob(ctx, jobId, reason);
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof JobError && error.code === 'not_found') notFound();
    log.error(
      { area: 'job-header', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'job close or reopen failed',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  revalidatePath(`/app/jobs/${jobId}`, 'layout');
  revalidatePath('/app/jobs');
  return { ok: true };
}
