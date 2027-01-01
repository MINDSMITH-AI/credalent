import 'server-only';
import { isAdmin, ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { undecidedOn } from '@/features/desk/domain/desk.ts';
import { getAssessment } from '@/server/assessment';
import { assessedRankings } from '@/server/assessed';
import { getDecisions } from '@/server/decisions';
import { getIntake } from '@/server/intake';
import { getInterviews } from '@/server/interviews';
import { allSharedDecided, evidenceFound, interviewCounts, latestRound, type ReadFacts } from '../domain/jobHeader.ts';

/**
 * The facts each job's steps are derived from (AIV-P1-279), for the job header and the Jobs list alike (AIV-P1-283), so
 * the two never disagree. Read through each contract in the context's transaction, one after another and for every job
 * at once (AIV-P1-574); every job must be one the context can see. Composed here: jobs imports neither assessment,
 * intake, interviews nor decisions.
 * shortcut: reads the jobs' results and the workspace's interviews whole; add per-job counts to assessment and
 * interviews when a workspace holds hundreds of open jobs.
 */
export async function loadJobFacts(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, ReadFacts>> {
  const facts = new Map<string, ReadFacts>();
  if (!jobIds.length) return facts;
  // A completed interview is one whose scorecard is in (AIV-P1-172); every role may list them, an interviewer only
  // their own.
  const interviews = Map.groupBy(
    [
      ...(await getInterviews().listInterviews(ctx, 'ongoing')),
      ...(await getInterviews().listInterviews(ctx, 'completed')),
    ],
    (i) => i.jobId,
  );
  // Interviewers may not read packs (`pack.view`).
  // shortcut: an interviewer's facts hold their own interviews and no packs, so their Decision step stays Not started
  // and the round state is theirs; give interviewers job-level counts from the contracts if they act on the stepper.
  const packs = Map.groupBy(
    ctx.role === 'interviewer' ? [] : await getDecisions().listWorkspacePacks(ctx),
    (p) => p.jobId,
  );
  const rankings = await getAssessment().listApplicantRankings(ctx, jobIds);
  const people = await getIntake().peopleOnJobs(ctx, jobIds);
  const assessed = await assessedRankings(ctx, rankings);
  // Read only for a job whose packs are decided: the one case someone left undecided changes (AIV-P1-799).
  const decided = jobIds.filter((id) => allSharedDecided(packs.get(id) ?? []));
  const applied = decided.length ? await getIntake().listApplicationsForJobs(ctx, decided) : null;
  const withHire = decided.filter((id) => packs.get(id)?.some((p) => p.hired));
  const hires = withHire.length ? await getDecisions().listHiresForJobs(ctx, withHire) : null;
  for (const id of jobIds) {
    // The ranking lists the candidates assessed on the approved version who still apply (`countAssessed`'s count), so
    // "N of M" never exceeds M; `listRankings` does not filter by applicants. "People with evidence" is `evidenceFound`'s,
    // as Value counts it (AIV-P1-326).
    // Without anyone removed or withdrawn, as the ranking page counts (AIV-P1-782).
    const ranking = rankings[id];
    if (!ranking) throw new ForbiddenError();
    const rows = (assessed.get(id) ?? []).filter((r) => people.get(id)?.has(r.candidateId));
    const jobPacks = packs.get(id) ?? [];
    facts.set(id, {
      ...evidenceFound(rows),
      imported: people.get(id)?.size ?? 0,
      round: latestRound(interviews.get(id) ?? []),
      interviews: interviewCounts(interviews.get(id) ?? [], ctx.userId, isAdmin(ctx.role)),
      packReady: jobPacks.some((p) => p.status === 'ready'),
      decided: decided.includes(id) && undecidedOn(applied?.get(id) ?? [], hires?.get(id)).length === 0,
    });
  }
  return facts;
}
