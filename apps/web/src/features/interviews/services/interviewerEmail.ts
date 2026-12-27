import 'server-only';
import type { Tx } from '@credalent/db';
import type { Interview } from '@credalent/interviews';
import type { Sender } from '@credalent/notifications';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { getNotifications, senderFor } from '@/server/notifications';
import { slotId } from '@credalent/interviews/composition';

/**
 * "Round 2 interview: Senior AI Engineer, 3 Dec 2026, 11:00 Gulf time" to the interviewer, with the scorecard link and
 * `interview.ics` (AIV-P2-091), queued in the schedule's own transaction, so a rolled-back schedule sends nothing. From
 * the recruiter who confirmed the time; replies go to them. It names the job, round and time only, never the candidate.
 * Nothing is queued where sending is off (OUTBOUND, AIV-P1-165).
 */
export async function queueInterviewerEmail(
  ctx: WorkspaceContext,
  interviewId: string,
  /** Who the email is from; the member who confirmed the time, unless a guest's round was set up by another (AIV-P1-E19). */
  fromUserId = ctx.userId,
): Promise<void> {
  if (!getNotifications()) return;
  const interview = await getInterviews().getInterview(ctx, interviewId);
  const job = interview && (await getJobs().getJob(ctx, interview.jobId));
  if (!interview || !job) throw new Error('the scheduled interview was not found');
  await queueCalendarFile(ctx, {
    interview,
    jobTitle: job.title,
    sender: await senderFor(ctx, fromUserId),
  });
}

/** The same email for an interview already read: a time the candidate chose (AIV-P1-312) has no member behind it. */
export async function queueCalendarFile(
  scope: { tx: Tx; workspaceId: string },
  { interview, jobTitle, sender }: { interview: Interview; jobTitle: string; sender: Sender },
): Promise<void> {
  const email = getNotifications();
  if (!email) return;
  const at = interview.scheduledAt;
  if (!at) throw new Error('the interview has no time');
  const interviewer = await getIdentity().getUser(interview.interviewerUserId, scope);
  if (!interviewer) throw new Error('interviewer not found');
  const bookedAt = new Date();
  // As the interviewer chose (AIV-P2-182): in their quiet time it waits, unless the interview would come first.
  await email.notifications.queueMemberEmail(
    { tx: scope.tx, workspaceId: scope.workspaceId },
    interview.interviewerUserId,
    {
      latest: at,
      jobId: interview.jobId,
      template: 'interview-scheduled',
      to: interviewer.email,
      causedBy: slotId(interview, at),
      sender,
      // An interview already held, handed over for its scorecard (AIV-P2-213): kept for its overdue reminder, not sent.
      hold: at <= bookedAt,
      data: {
        interviewId: interview.id,
        jobTitle,
        round: interview.round,
        roundName: interview.roundName,
        scheduledAt: at,
        bookedAt,
        link: `${email.origin}/app/interviews/${interview.id}`,
        // One more on each move (AIV-P1-310), so the interviewer's calendar moves the event it has.
        sequence: interview.timesMoved,
      },
    },
  );
}
