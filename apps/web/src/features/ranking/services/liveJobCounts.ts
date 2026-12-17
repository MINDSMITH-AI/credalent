import 'server-only';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { liveJobCounts } from '../domain/ranking.ts';

/**
 * Each person's live applications over every job the member may see (AIV-P1-527), keyed by person id. `listJobs` holds
 * the member's job scope and `listApplicationsForJob` authorises each job again, so a hiring owner's count covers only
 * the jobs granted to them.
 */
// shortcut: one applicant read per job, as Candidates and the profile read them; add a counts-by-person read to intake
// when a workspace runs dozens of jobs.
export async function loadLiveJobCounts(ctx: WorkspaceContext): Promise<Record<string, number>> {
  const applications = [];
  for (const job of await getJobs().listJobs(ctx))
    applications.push(...(await getIntake().listApplicationsForJob(ctx, job.id)));
  return liveJobCounts(applications);
}
