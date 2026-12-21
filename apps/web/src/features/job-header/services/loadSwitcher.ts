import 'server-only';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getJobs } from '@/server/jobs';
import { inSwitchOrder, type SwitchJob } from '../domain/switcher.ts';

/**
 * The jobs the job switcher lists (AIV-P1-712): `listJobsForDesk`, the Jobs list's own read, which the jobs contract
 * narrows to the member's granted jobs and row-level security to the workspace.
 */
export async function loadSwitcherJobs(ctx: WorkspaceContext): Promise<SwitchJob[]> {
  const jobs = await getJobs().listJobsForDesk(ctx);
  return inSwitchOrder(
    jobs.map((job) => ({
      id: job.id,
      title: job.title,
      approved: job.rubric.approved,
      closed: job.stage === 'closed',
    })),
  );
}
