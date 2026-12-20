import 'server-only';
import { salaryAgainstBand } from '@credalent/intake';
import { JOB_SCOPED_ROLES } from '@credalent/workspaces';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import type { PracticalFactsData } from '../domain/practicalFacts.ts';

/**
 * The "Practical facts" panel (AIV-P2-163): the application's facts, the salary against the job's band, and whether
 * this member may edit them. Read only after the profile's own checks passed; `getPracticalFacts` authorises the job
 * again (`candidate.view`). Null with no workspace.
 */
export async function loadPracticalFacts(applicationId: string, jobId: string): Promise<PracticalFactsData | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    const facts = await getIntake().getPracticalFacts(ctx, applicationId);
    const job = await getJobs().getJob(ctx, jobId);
    return {
      applicationId,
      facts,
      band: salaryAgainstBand(facts, job?.facts?.salary),
      // As `candidate.create` allows: admins and recruiters; intake checks it again on save.
      canEdit: !JOB_SCOPED_ROLES.includes(ctx.role),
    };
  });
  return result && result.value;
}
