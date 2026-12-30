'use server';

import { JobError, type Seniority } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { factsFromValues } from '@/features/job-new/domain/jobFacts.ts';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { dayOf, deadlineOf, editDetailsSchema, seniorityOf, type EditDetailsResult } from '../domain/editDetails.ts';

/**
 * Saves a job's title, description, location, next deadline (AIV-P2-018) and application days (AIV-P3-017) from its header (AIV-P1-207): admins and recruiters on the job
 * (`job.edit_details`); anyone else gets the 403 page, a job outside the workspace the 404. The rubric never changes.
 */
export async function editJobDetails(input: unknown): Promise<EditDetailsResult> {
  const parsed = editDetailsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const {
    jobId,
    deadlineOn,
    deadlineKind,
    applicationsOpenOn,
    applicationsCloseOn,
    seniorityTrack,
    seniorityLevel,
    title,
    description,
    location,
    team,
    workPattern,
    ...factValues
  } = parsed.data;
  const details = {
    title,
    description,
    location,
    ...(team !== undefined && { team: team || null }),
    ...(workPattern !== undefined && { workPattern: workPattern || null }),
  };
  // The form posts every field or none: none keeps the job's (AIV-P1-687).
  const facts = Object.values(factValues).some((v) => v !== undefined) ? factsFromValues(factValues) : undefined;
  if (facts === 'invalid') return { ok: false, error: 'facts' };
  const nextDeadline = deadlineOf({ deadlineOn, deadlineKind });
  const seniority = seniorityOf(seniorityTrack, seniorityLevel);
  let result;
  try {
    result = await inActiveWorkspace((ctx) =>
      getJobs().updateJobDetails(ctx, jobId, {
        ...details,
        ...(nextDeadline !== undefined && { nextDeadline }),
        // Checked by the jobs module (`JobError('seniority')`): a level of the other track is refused there.
        ...(seniority !== undefined && { seniority: seniority as Seniority | null }),
        ...(facts !== undefined && { facts }),
        applicationsOpenOn: dayOf(applicationsOpenOn),
        applicationsCloseOn: dayOf(applicationsCloseOn),
      }),
    );
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof JobError && error.code === 'not_found') notFound();
    if (error instanceof JobError && error.code === 'application_days_order') return { ok: false, error: 'daysOrder' };
    if (error instanceof JobError && error.code === 'seniority') return { ok: false, error: 'seniority' };
    log.error(
      { area: 'job-header', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'job details update failed',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  revalidatePath(`/app/jobs/${jobId}`, 'layout');
  revalidatePath('/app/jobs');
  revalidatePath('/app');
  return { ok: true };
}
