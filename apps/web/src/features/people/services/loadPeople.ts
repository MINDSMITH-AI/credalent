import 'server-only';
import { assessedRankings } from '@/server/assessed';
import { getAssessment } from '@/server/assessment';
import { getDecisions } from '@/server/decisions';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { getCandidates } from '@/server/people';
import { inActiveWorkspace } from '@/server/workspace';
import { currentInterviewsOf } from '@/features/application-state';
import { tellApart } from '@/features/ranking/domain/tellApart.ts';
import { liveJobCounts, toCandidateRows, underOneRule, withInterview } from '@/features/ranking/domain/ranking.ts';
import { inLiveView, toPeople, type PeopleData } from '../domain/people.ts';

/**
 * Candidates (all jobs), AIV-P1-048: each open job's assessed applicants, as its ranking lists them, folded into one row
 * per person. Only the active workspace's jobs and people are read: the request context sets the workspace, and
 * row-level security and each contract's job scope hold it (ADR-005). Null with no workspace.
 */
export async function loadPeople(): Promise<PeopleData | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    const jobs = (await getJobs().listJobs(ctx)).filter((job) => job.stage !== 'closed');
    const interviews = await currentInterviewsOf(ctx);
    const rankings = await getAssessment().listApplicantRankings(
      ctx,
      jobs.map((job) => job.id),
    );
    // Never ranked from a draft rubric: nobody on such a job is assessed yet, so it is read no further.
    const ranked = jobs.flatMap((job) => {
      const ranking = rankings[job.id];
      return ranking?.status === 'ranked' ? [{ ...job, ranking: ranking.rows }] : [];
    });
    const jobIds = ranked.map((job) => job.id);
    const applied = await getIntake().listApplicationsForJobs(ctx, jobIds);
    // One read for every job: whose empty result counts (AIV-P1-782).
    const assessed = await assessedRankings(ctx, rankings);
    const packs = await getDecisions().listPacksForJobs(ctx, jobIds);
    // Who answered a request, so their next step is to review it, as on their profile (AIV-P1-783).
    const requests = await getEvidence().listOpenRequestsForJobs(ctx, jobIds);
    const people = ranked.flatMap((job) =>
      (applied.get(job.id) ?? []).map((a) => ({ personId: a.personId, name: a.displayName, addedAt: a.receivedAt })),
    );
    const twins = [...tellApart(people).keys()];
    const known = twins.length ? await getCandidates().getPeople(ctx, twins) : undefined;
    const apart = tellApart(people.map((p) => ({ ...p, email: known?.get(p.personId)?.emails[0] })));
    const lists = ranked.map((job) => {
      const counted = new Set(assessed.get(job.id)?.map((r) => r.candidateId));
      const requested = new Map((requests.get(job.id) ?? []).map((r) => [r.candidateId, r.state] as const));
      const inPack = new Set(
        (packs.get(job.id) ?? []).filter((pack) => pack.status === 'ready').flatMap((pack) => pack.candidateIds),
      );
      // Competency names are not shown here, so none are resolved.
      const rows = toCandidateRows(applied.get(job.id) ?? [], job.ranking, () => undefined)
        .map((row) => {
          const request = requested.get(row.personId);
          const namesake = apart.get(row.personId);
          return withInterview(
            {
              ...row,
              ...(inPack.has(row.personId) && { inPack: true as const }),
              ...(request && { request }),
              ...(namesake && { apart: namesake }),
            },
            interviews,
          );
        })
        .map((row) => underOneRule(row, !counted.has(row.personId)))
        .filter(inLiveView);
      return { id: job.id, title: job.title, rows };
    });
    // One read of every listed person's applications in any job (admins and recruiters, who alone reach this page).
    const ids = [...new Set(lists.flatMap((list) => list.rows.map((row) => row.personId)))];
    return { lists, live: liveJobCounts(await getIntake().listApplicationsOfPeople(ctx, ids)) };
  });
  return result && toPeople(result.value.lists, result.value.live);
}
