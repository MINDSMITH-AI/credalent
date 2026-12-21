import 'server-only';
import { JOB_SCOPED_ROLES } from '@credalent/workspaces';
import { z } from 'zod';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';

/**
 * Whether the member may open a candidate's profile (for one job, or with none asked yet): the page's title uses it,
 * never loadProfile, whose many reads held the pool through hover prefetches (AIV-P1-709). 'forbidden' and 'notFound'
 * as loadProfile decides them for a job; a copy of its first steps, kept here because importing loadProfile into the
 * title is the bug. null with no workspace. One job read and one applicant list for a job; one
 * application read with no job (job-scoped members skip it, as the layout does: it is refused them).
 */
export async function loadProfileAccess(
  candidateId: string,
  jobId: string | undefined,
): Promise<'ok' | 'notFound' | 'forbidden' | null> {
  if (!z.uuid().safeParse(candidateId).success || (jobId !== undefined && !z.uuid().safeParse(jobId).success))
    return 'notFound';
  const result = await inActiveWorkspace(async (ctx) => {
    const jobScoped = JOB_SCOPED_ROLES.includes(ctx.role);
    if (jobId === undefined) {
      // shortcut: a job-scoped member with no ?job gets the title even when no granted job has the person (the page still 404s); add a granted-jobs read if that title matters.
      if (jobScoped) return 'ok';
      return (await getIntake().listApplicationsOfPeople(ctx, [candidateId])).length ? 'ok' : 'notFound';
    }
    if (!(await getJobs().getJob(ctx, jobId))) return jobScoped ? 'forbidden' : 'notFound';
    // shortcut: reads the job's whole applicant list to find one, as loadProfile does; add a single-application read to intake past ~500.
    return (await getIntake().listApplicationsForJob(ctx, jobId)).some((a) => a.personId === candidateId)
      ? 'ok'
      : 'notFound';
  });
  return result && result.value;
}
