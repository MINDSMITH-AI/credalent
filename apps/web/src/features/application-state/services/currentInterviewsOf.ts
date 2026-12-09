import 'server-only';
import type { WorkspaceContext } from '@credalent/workspaces';
import { sameDay } from '@/features/interviews/domain/interviews.ts';
import { currentInterviews } from '@/features/ranking/domain/ranking.ts';
import { getInterviews } from '@/server/interviews';
import { workspaceTimeZone } from '@/server/workspace';

/**
 * Each application's current interview round (AIV-P2-007), from the interviews the member may see: the contract checks
 * `interview.view` and job scope, and gives an interviewer only their own. The stage line of the ranking, Candidates and
 * the profile reads it, so they name one stage (AIV-P1-321).
 */
// shortcut: reads every interview the member may see, not only this job's; filter by job in the contract past ~500.
export async function currentInterviewsOf(ctx: WorkspaceContext) {
  const interviews = getInterviews();
  const now = new Date();
  const timeZone = await workspaceTimeZone(ctx);
  return currentInterviews(
    [...(await interviews.listInterviews(ctx, 'ongoing')), ...(await interviews.listInterviews(ctx, 'completed'))],
    (at) => sameDay(at, now, timeZone),
  );
}
