import 'server-only';
import { recruits, type WorkspaceContext } from '@credalent/workspaces';
import { getIntake } from '@/server/intake';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { getDecisions } from '@/server/decisions';
import { mayMeetAgain, type NextRoundOffer } from '../domain/interviews.ts';

/** Admins, and recruiters who act on the job: one who only looks at it (ADR-029 point 11) plans no round. */
export const plansRounds = (ctx: WorkspaceContext, jobId: string) =>
  recruits(ctx.role) && !ctx.reach?.lookJobIds.includes(jobId);

/**
 * The round to offer after an application's last held one (AIV-P1-784), on its submitted scorecard and the candidate's
 * profile: only once every interviewer of that round has submitted and recommended the person, or the hiring owner has
 * put them on the Round 2 shortlist. Null with no further round on the job's plan, for a closed job and for a member
 * who may not plan interviews. A read: `planNextRound` authorises and checks again, and only a person's click calls it.
 */
// SAFETY: a recommendation is offered as a next step, never taken as one: nothing here plans, moves or contacts anyone
// (AGENTS.md 1.5).
export async function nextRoundOffer(
  ctx: WorkspaceContext,
  { applicationId, jobId }: { applicationId: string; jobId: string },
): Promise<NextRoundOffer | null> {
  // SAFETY: asked before any read below refuses: a refusal here would take the whole profile or scorecard page with it.
  if (!plansRounds(ctx, jobId)) return null;
  const interviews = getInterviews();
  const mine = (i: { applicationId: string }) => i.applicationId === applicationId;
  // "Ongoing" holds a scorecard sent in before its interview's time too: that round is not held yet (AIV-P1-487).
  if ((await interviews.listInterviews(ctx, 'ongoing')).some(mine)) return null;
  const held = (await interviews.listInterviews(ctx, 'completed')).filter(mine);
  const round = Math.max(0, ...held.map((i) => i.round));
  const last = held.filter((i) => i.round === round);
  const [first] = last;
  if (!first || (await getJobs().getJob(ctx, jobId))?.stage === 'closed') return null;
  // A guest put on the round who has not accepted yet still has their part to come (AIV-P1-486).
  const waiting = await interviews.listPendingInterviewers(
    ctx,
    last.map((i) => i.id),
  );
  if (Object.values(waiting).some((ids) => ids.length > 0)) return null;
  const next = (await interviews.getRoundPlan(ctx, jobId))?.rounds[round];
  const application = (await getIntake().listApplicationsForJob(ctx, jobId)).find(
    (a) => a.applicationId === applicationId,
  );
  if (!next || !application) return null;
  const { stage, personId } = application;
  const hires = await getDecisions().listHiresForJobs(ctx, [jobId]);
  if (!mayMeetAgain(stage, hires.get(jobId.toLowerCase()) === personId)) return null;
  const recommendations = await interviews.submittedRecommendations(ctx, jobId);
  const recommended = last.every((i) => recommendations[i.id] === 'shortlist');
  return recommended || (stage === 'round2_shortlist' && round === 1)
    ? { interviewId: first.id, after: round, round: round + 1, name: next.name }
    : null;
}
