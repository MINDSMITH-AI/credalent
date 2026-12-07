'use server';

import { InterviewError } from '@credalent/interviews';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { workspaceAction } from '@/server/workspace';
import { sendInvitationSchema, type CreateLinkResult, type SendInvitationInput } from '../domain/invitation.ts';
import { InvitationRefused } from './invitationSend.ts';
import { createInvitationLink } from './invitationLink.ts';

// Hiring owners and interviewers are refused before anything is read: an action with no job is refused for them.
const create = workspaceAction(
  'interview.schedule',
  (ctx, input: SendInvitationInput) => createInvitationLink(ctx, input),
  { input: sendInvitationSchema },
);

/**
 * "Create link" (AIV-P1-307), only from the person's confirm in the preview, where Credalent's email is off: makes the
 * candidate's interview page link, replacing an earlier one, and gives back the link and the invitation text once, for the
 * person to send themselves. Admins and recruiters on the job; anyone else gets the 403 page, another workspace's interview
 * the 404 page. Where email is on it is refused: the invitation is sent instead. Logs ids and error names only, never the
 * link, the text or the candidate.
 */
export async function createInterviewLink(input: unknown): Promise<CreateLinkResult> {
  const parsed = sendInvitationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'changed' };
  try {
    const made = await create(parsed.data);
    // The row then reads "Link created, not emailed".
    revalidatePath('/app', 'layout');
    return { ok: true, ...made };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof InvitationRefused) {
      // Where email is on, or off without its key, there is nothing to copy: the same words as any other failure.
      const { outcome } = error;
      return {
        ok: false,
        error: outcome === 'noTime' ? 'changed' : outcome === 'emailOff' || outcome === 'noEmail' ? 'failed' : outcome,
      };
    }
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof InterviewError && error.code === 'interview_not_found') notFound();
    // Rescheduled, withdrawn or cancelled while the link was made (the row lock re-checks it): the preview is stale.
    if (error instanceof InterviewError && error.code === 'not_schedulable') return { ok: false, error: 'changed' };
    log.error(
      { area: 'interviews', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'interview link not created',
    );
    return { ok: false, error: 'failed' };
  }
}
