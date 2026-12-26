import 'server-only';
import { InterviewError, joinPath } from '@credalent/interviews';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { getNotifications, senderFor } from '@/server/notifications';
import { getAudit } from '@/server/operator';
import { getCandidates } from '@/server/people';
import { getWorkspaces } from '@/server/workspace';
import { firstNameOf } from '@/features/evidence-requests/domain/request.ts';
import type { InvitationError } from '../domain/invitation.ts';
import { toInterviewRows } from './loadInterviews.ts';
import { slotId } from '@credalent/interviews/composition';

// The candidate's interview invitation (AIV-P2-090), shared by the Schedule dialog's "Send invitation" and the
// assistant's send_interview_invitation (AIV-P1-248), so both check and send the same way. Server only: no 'use server',
// so neither function is a server action of its own.

/** Thrown inside the send's transaction, so a refusal writes nothing. `noTime`: the interview has no time yet. */
export class InvitationRefused extends Error {
  readonly outcome: InvitationError | 'noTime' | 'emailOff';
  constructor(outcome: InvitationRefused['outcome']) {
    super(outcome);
    this.outcome = outcome;
  }
}

/**
 * The interview an invitation, or its page link, is for, checked as the send checks it: the interview and its job
 * (`interview.schedule` on it, hiring owners and interviewers refused) and a time still to come (`scheduledAt`, when given,
 * must be the stored one). Writes nothing.
 */
export async function bookedInterview(ctx: WorkspaceContext, interviewId: string, scheduledAt?: string) {
  const interview = await getInterviews().getInterview(ctx, interviewId);
  const job = interview && (await getJobs().getJob(ctx, interview.jobId));
  if (!interview || !job) throw new InterviewError('interview_not_found');
  await getWorkspaces().authorize(ctx, 'interview.schedule', { jobId: job.id, clientId: job.clientId });
  const at = interview.scheduledAt;
  if (!at && interview.status === 'to_schedule') throw new InvitationRefused('noTime');
  // A scheduled interview whose time has passed reads `scorecard_due`; anything else, or another time, has moved on.
  if (
    !at ||
    (scheduledAt !== undefined && at.getTime() !== new Date(scheduledAt).getTime()) ||
    (interview.status !== 'scheduled' && interview.status !== 'scorecard_due')
  )
    throw new InvitationRefused('changed');
  // Its scorecard is in already (AIV-P1-487): nobody is invited to an interview that has been scored.
  if (interview.scorecardEarly) throw new InvitationRefused('changed');
  if (at <= new Date()) throw new InvitationRefused('pastTime');
  return { interview, at, job };
}

/**
 * The interview's invitation as it would be sent now, checked as the send checks it: sending on (OUTBOUND, AIV-P1-165),
 * `bookedInterview`'s checks, and the candidate's first email on record. Writes nothing.
 */
export async function invitationFor(ctx: WorkspaceContext, interviewId: string, scheduledAt?: string) {
  const email = getNotifications();
  if (!email) throw new InvitationRefused('emailOff');
  const { interview, at, job } = await bookedInterview(ctx, interviewId, scheduledAt);
  // shortcut: the first email on record (hers, then a merged record's, AIV-P1-296), as an evidence request does; let
  // the recruiter choose when a pilot candidate has several.
  const [to] = await getCandidates().contactEmails(ctx, interview.candidateId);
  if (!to) throw new InvitationRefused('noEmail');
  const interviewer = await getIdentity().getUser(interview.interviewerUserId, ctx);
  const [row] = await toInterviewRows(ctx, [interview], new Date());
  if (!interviewer || !row) throw new InvitationRefused('failed');
  return { email, interview, at, job, to, interviewer, row };
}

/** The invitation's data, the same for the email that is sent and the text that is copied where none is (AIV-P1-307). */
export function invitationData(
  { interview, at, job, interviewer, row }: Omit<Awaited<ReturnType<typeof invitationFor>>, 'email' | 'to'>,
  interviewUrl: string,
  deleteUrl: string,
) {
  return {
    jobTitle: job.title,
    firstName: firstNameOf(row.candidate),
    round: interview.round,
    roundName: interview.roundName,
    interviewer: interviewer.displayName ?? interviewer.email,
    scheduledAt: at,
    competencies: row.competencies,
    interviewUrl,
    meetingTool: interview.meetingTool,
    deleteUrl,
  };
}

/**
 * Queues the candidate's invitation for the slot, replying to the member, with the signed delete-data link, and audits
 * it last; `connector` names the assistant it came through (`via: connector`) and how it was confirmed, the note. Only
 * from a person's confirm of its preview (AGENTS.md 1.5). This slot's invitation already queued fails on
 * `message_interview_invitation_key`.
 */
export async function sendInvitation(
  ctx: WorkspaceContext,
  { interviewId, scheduledAt }: { interviewId: string; scheduledAt: string },
  connector?: { client: string; tool: string; reason: string },
): Promise<void> {
  const { email, interview, at, job, to, interviewer, row } = await invitationFor(ctx, interviewId, scheduledAt);
  // The candidate's interview page link (AIV-P1-199): made here, so it opens when the invitation goes out and replaces
  // an earlier one. Its token is in the email once; the meeting link is on the page, never in the email.
  const { token } = await getInterviews().issueCandidateLink(ctx, interviewId);
  // SAFETY: queued only here, from the person's "Send invitation" in the preview (AGENTS.md 1.5); never on schedule.
  await email.notifications.queueEmail(
    { tx: ctx.tx, workspaceId: ctx.workspaceId },
    {
      template: 'interview-invitation',
      to,
      causedBy: slotId(interview, at),
      sender: await senderFor(ctx),
      data: invitationData(
        { interview, at, job, interviewer, row },
        `${email.origin}${joinPath(token)}`,
        email.notifications.deleteUrl(ctx.workspaceId, interview.candidateId),
      ),
    },
  );
  // The audit entry is the last statement before commit (AGENTS.md 3.6).
  await getAudit().record(
    { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
    {
      action: 'interview.invitation_sent',
      subject: { type: 'interview', id: interview.id },
      ...(connector && {
        note: connector.reason,
        after: { via: 'connector', client: connector.client, tool: connector.tool },
      }),
    },
  );
}
