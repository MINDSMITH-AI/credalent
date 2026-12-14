import 'server-only';
import { getDecisions } from '@/server/decisions';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { isWaitingPack, packsListRows, type PacksListRow } from '../domain/packsList.ts';

/**
 * Every decision pack the member may read, newest first, with its job's title (AIV-P1-219). The decisions module
 * authorises it per job (`pack.view`); the jobs contract names the jobs, under the same job scope. Null with no
 * workspace.
 */
export async function loadPacksList(): Promise<PacksListRow[] | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    const packs = await getDecisions().listWorkspacePacks(ctx);
    const jobs = await getJobs().listJobsForDesk(ctx);
    const open = new Set(jobs.filter((j) => isWaitingPack({ status: 'ready' }, j)).map((j) => j.id));
    return packsListRows(packs, new Map(jobs.map((j) => [j.id, j.title])), open);
  });
  return result && result.value;
}
