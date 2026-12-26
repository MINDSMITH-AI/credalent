'use server';

import { JobError } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getDecisions } from '@/server/decisions';
import { getEvidence } from '@/server/evidence';
import { getJobs } from '@/server/jobs';
import { featureLock } from '@/server/features';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { closeJobSchema, type CloseJobResult } from '../domain/closeJob.ts';
import { dayOf } from '../domain/editDetails.ts';

/**
 * Closes or reopens a job from its header (AIV-P1-206): admins and recruiters on the job (`job.change_stage`); anyone
 * else gets the 403 page, a job outside the workspace the 404. The reason is the audit note. Nobody is contacted.
 * Closing also closes the job's open evidence requests and revokes its live client links (AIV-P1-478).
 * Reopening sets the day applications close (AIV-P1-725); a past one is refused.
 */
export async function closeJob(input: unknown): Promise<CloseJobResult> {
  const parsed = closeJobSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { jobId, reopen, reason, applicationsCloseOn } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      if (reopen) {
        // A reopened job is a live job again (AIV-P5-070): the job's own authorisation first, then the limit.
        const job = await getJobs().getJob(ctx, jobId);
        if (!job) throw new JobError('not_found');
        await getWorkspaces().authorize(ctx, 'job.change_stage', { jobId: job.id, clientId: job.clientId });
        // A job already open (a double submit) takes no new place, whatever the limit.
        if (job.stage === 'closed') {
          const lock = await featureLock(ctx, 'core.jobs');
          // Read again after the claim: the same reopen sent twice waits there, then finds the job open.
          if (lock && (await getJobs().getJob(ctx, jobId))?.stage === 'closed') return lock;
        }
        return getJobs().reopenJob(ctx, jobId, reason, dayOf(applicationsCloseOn));
      }
      // Closing stops what still reaches people about the job (AIV-P1-478), in the same transaction: open evidence
      // requests close, so no reminder goes out, and live client links stop working. Each is audited by its module;
      // the job's own close is audited last. Reopening brings neither back. Interviews stay for a person to cancel.
      // One lock order (AIV-P1-517): closeJob locks the job's row first and runs these inside it, so a send holding the
      // job (`holdOpen`) either committed before, and its link is revoked here, or waits and is refused.
      return getJobs().closeJob(ctx, jobId, reason, async () => {
        const evidence = getEvidence();
        for (const { id } of await evidence.listOpenRequests(ctx, jobId)) await evidence.closeRequest(ctx, id);
        const decisions = getDecisions();
        for (const pack of await decisions.listPacks(ctx, jobId))
          for (const share of await decisions.listShares(ctx, pack.id))
            if (share.state === 'active') await decisions.revokeShare(ctx, share.id);
      });
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof JobError && error.code === 'not_found') notFound();
    if (error instanceof JobError && error.code === 'application_close_past') return { ok: false, error: 'dayPast' };
    if (error instanceof JobError && error.code === 'application_days_order') return { ok: false, error: 'daysOrder' };
    log.error(
      { area: 'job-header', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'job close or reopen failed',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  if (result.value) return { ok: false, ...result.value };
  revalidatePath(`/app/jobs/${jobId}`, 'layout');
  revalidatePath('/app/jobs');
  return { ok: true };
}
