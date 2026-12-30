import 'server-only';
import type { JobRanking, RankingRow } from '@credalent/assessment';
import { recruits, type WorkspaceContext } from '@credalent/workspaces';
import { assessedResults } from '@/features/evidence-profile/domain/cvStatus.ts';
import { getEvidence } from './evidence';

/**
 * Each job's ranking rows that count as assessed (AIV-P1-776, `assessedResults`), by job id. CV statuses are read only
 * for results that cite nothing: admins and recruiters in one read for every job, a hiring owner job by job through
 * evidence's own check on each candidate's job.
 * shortcut: a hiring owner costs one status read per job with empty results, plus an authorisation read per empty
 * person; let `listCvStatusesForJobs` narrow by job scope when their pages slow down.
 * shortcut: an interviewer's counts keep an empty result on an unreadable CV; read theirs too if they act on the figure.
 */
export async function assessedRankings(
  ctx: WorkspaceContext,
  rankings: Readonly<Record<string, JobRanking>>,
): Promise<Map<string, RankingRow[]>> {
  const jobs = Object.entries(rankings).map(
    ([jobId, ranking]) => [jobId, ranking.status === 'ranked' ? ranking.rows : []] as const,
  );
  const empty = new Map(
    jobs.flatMap(([jobId, rows]): [string, string[]][] => {
      const ids = rows.filter((row) => row.notYetScored).map((row) => row.candidateId);
      return ids.length ? [[jobId, ids]] : [];
    }),
  );
  let statuses: Awaited<ReturnType<ReturnType<typeof getEvidence>['listCvStatusesForJobs']>> = new Map();
  if (empty.size && recruits(ctx.role)) statuses = await getEvidence().listCvStatusesForJobs(ctx, empty);
  if (ctx.role === 'hiring_owner')
    // One after another: the reads share the request's transaction.
    for (const [jobId, ids] of empty) statuses.set(jobId, await getEvidence().listCvStatuses(ctx, jobId, ids));
  return new Map(jobs.map(([jobId, rows]) => [jobId, assessedResults(rows, statuses.get(jobId) ?? [])]));
}
