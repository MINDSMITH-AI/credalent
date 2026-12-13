import 'server-only';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { toPool, type PoolPerson } from '../domain/pool.ts';

/**
 * Talent pool, AIV-P1-516: the people moved to the pool from any of the workspace's jobs, closed ones too. Only the
 * active workspace's jobs and people are read (ADR-005). Null with no workspace.
 * shortcut: one read per job in one transaction; add a cross-job read to intake when a workspace runs dozens of jobs.
 */
export async function loadPool(): Promise<PoolPerson[] | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    const lists = [];
    for (const job of await getJobs().listJobs(ctx))
      lists.push({ id: job.id, title: job.title, applications: await getIntake().listApplicationsForJob(ctx, job.id) });
    return toPool(lists);
  });
  return result && result.value;
}
