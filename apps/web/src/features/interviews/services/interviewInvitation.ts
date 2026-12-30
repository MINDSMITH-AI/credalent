'use server';

import { DbQueryError } from '@credalent/db/client';
import { InterviewError } from '@credalent/interviews';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getCandidates } from '@/server/people';
import { workspaceAction } from '@/server/workspace';
import {
  sendInvitationSchema,
  type SendInvitationInput,
  type SendInvitationResult,
  type StoredInvitation,
} from '../domain/invitation.ts';
import { bookedInterview, InvitationRefused, sendInvitation } from './invitationSend.ts';

// Hiring owners and interviewers are refused before anything is read: an action with no job is refused for them.
const send = workspaceAction(
  'interview.schedule',
  (ctx, input: SendInvitationInput): Promise<void> => sendInvitation(ctx, input),
  { input: sendInvitationSchema },
);

/**
 * "Send invitation" (AIV-P2-090), only from the person's confirm in the preview: queues the candidate's invitation for
 * the slot, replies to the recruiter, with the signed delete-data link, and audits it last (`sendInvitation`). Admins
 * and recruiters on the job; anyone else gets the 403 page, another workspace's interview the 404 page. The slot's
 * invitation already sent (a repeat, a double click) sends nothing more and answers as sent. Logs ids and error names
 * only.
 */
export async function sendInterviewInvitation(input: unknown): Promise<SendInvitationResult> {
  const parsed = sendInvitationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'changed' };
  try {
    await send(parsed.data);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof InvitationRefused) {
      // The preview is not offered where sending is off (OUTBOUND, AIV-P1-165), and it opens only once a time is saved.
      const { outcome } = error;
      return { ok: false, error: outcome === 'emailOff' ? 'failed' : outcome === 'noTime' ? 'changed' : outcome };
    }
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof InterviewError && error.code === 'interview_not_found') notFound();
    // Rescheduled, withdrawn or cancelled while the link was made (the row lock re-checks it): the preview is stale.
    if (error instanceof InterviewError && error.code === 'not_schedulable') return { ok: false, error: 'changed' };
    // This slot's invitation is already queued: the second send rolled back whole, its audit entry included.
    if (error instanceof DbQueryError && error.constraint === 'message_interview_invitation_key') return { ok: true };
    log.error(
      { area: 'interviews', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'interview invitation failed',
    );
    return { ok: false, error: 'failed' };
  }
  log.info({ area: 'interviews', interviewId: parsed.data.interviewId }, 'interview invitation queued');
  return { ok: true };
}

// SAFETY: admins and recruiters on the job only (AGENTS.md 1.9): `bookedInterview` authorises the job before the read.
const recipient = workspaceAction(
  'interview.schedule',
  async (ctx, { interviewId, scheduledAt }: SendInvitationInput): Promise<StoredInvitation> => {
    const { interview } = await bookedInterview(ctx, interviewId, scheduledAt);
    // The address `invitationFor` sends to.
    const [to] = await getCandidates().contactEmails(ctx, interview.candidateId);
    return { email: to ?? null, meetingTool: interview.meetingTool };
  },
  { input: sendInvitationSchema },
);

/**
 * The address and call tool the invitation preview shows (AIV-P1-774): in the answer's body only, never in a URL or a
 * log. Says when the slot has moved on or passed; null when it cannot be read. Anyone who may not send it gets the 403
 * page.
 */
export async function invitationRecipient(input: unknown): Promise<StoredInvitation | 'changed' | 'pastTime' | null> {
  const parsed = sendInvitationSchema.safeParse(input);
  if (!parsed.success) return null;
  try {
    return await recipient(parsed.data);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof InvitationRefused) return error.outcome === 'pastTime' ? 'pastTime' : 'changed';
    log.warn(
      { area: 'interviews', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'invitation preview not read',
    );
    return null;
  }
}
