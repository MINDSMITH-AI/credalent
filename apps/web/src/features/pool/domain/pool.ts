import type { ApplicationListItem } from '@credalent/intake';

// AIV-P1-516: the people in the talent pool, from the jobs they were moved out of.

/** One person in the pool, with the job they came from. */
export type PoolPerson = { personId: string; name: string | null; jobId: string; jobTitle: string };

/**
 * One entry per person (the first job listed that holds them in the pool). An archived person is out of every list
 * (AIV-P2-140), the pool's too.
 */
export function toPool(jobs: { id: string; title: string; applications: ApplicationListItem[] }[]): PoolPerson[] {
  const seen = new Map<string, PoolPerson>();
  for (const job of jobs)
    for (const a of job.applications) {
      if (a.stage !== 'in_pool' || a.archivedAt || seen.has(a.personId)) continue;
      seen.set(a.personId, { personId: a.personId, name: a.displayName, jobId: job.id, jobTitle: job.title });
    }
  return [...seen.values()];
}

/** People a page of the talent pool shows. */
export const POOL_PAGE = 10;
