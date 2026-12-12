import 'server-only';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getAssessment } from '@/server/assessment';
import { getDecisions } from '@/server/decisions';
import { getIntake } from '@/server/intake';
import { getInterviews } from '@/server/interviews';
import { evidenceFound, latestRound, type ReadFacts } from '../domain/jobHeader.ts';

/**
 * The facts each job's steps are derived from (AIV-P1-279), for the job header and the Jobs list alike (AIV-P1-283), so
 * the two never disagree. Read through each contract in the context's transaction, one after another; every job must
 * be one the context can see. Composed here: jobs imports neither assessment, intake, interviews nor decisions.
 * shortcut: one ranking read and one applications count per job, and the workspace's interviews; add per-job counts to
 * assessment, intake and interviews when a workspace holds hundreds of open jobs.
 */
export async function loadJobFacts(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, ReadFacts>> {
  const facts = new Map<string, ReadFacts>();
  if (!jobIds.length) return facts;
  // A completed interview is one whose scorecard is in (AIV-P1-172); every role may list them, an interviewer only
  // their own.
  const interviews = [
    ...(await getInterviews().listInterviews(ctx, 'ongoing')),
    ...(await getInterviews().listInterviews(ctx, 'completed')),
  ];
  // Interviewers may not read packs (`pack.view`).
  // shortcut: an interviewer's facts hold their own interviews and no packs, so their Decision step stays Not started
  // and the round state is theirs; give interviewers job-level counts from the contracts if they act on the stepper.
  const packs = ctx.role === 'interviewer' ? [] : await getDecisions().listWorkspacePacks(ctx);
  for (const id of jobIds) {
    // The ranking lists the candidates assessed on the approved version who still apply (`countAssessed`'s count), so
    // "N of M" never exceeds M; `listRankings` does not filter by applicants. "Evidence found" is `evidenceFound`'s,
    // as Value counts it (AIV-P1-326).
    // shortcut: these counts still include anyone removed from the job (AIV-P1-465), which the ranking page leaves out;
    // read the job's applicants here too if the stepper's figure and the ranking's heading must agree.
    const ranking = await getAssessment().listRanking(ctx, id);
    const rows = ranking.status === 'ranked' ? ranking.rows : [];
    const ofJob = interviews.filter((i) => i.jobId === id);
    const jobPacks = packs.filter((p) => p.jobId === id);
    facts.set(id, {
      ...evidenceFound(rows),
      imported: await getIntake().countApplications(ctx, id),
      round: latestRound(ofJob),
      packReady: jobPacks.some((p) => p.status === 'ready'),
      // Every shared pack has its decisions (a pack records them for all its people at once, AIV-P2-011).
      decided: jobPacks.some((p) => p.status === 'decided') && !jobPacks.some((p) => p.status === 'ready'),
    });
  }
  return facts;
}
