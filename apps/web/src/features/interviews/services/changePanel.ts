'use server';

import { InterviewError } from '@credalent/interviews';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getInterviews } from '@/server/interviews';
import { inActiveWorkspace } from '@/server/workspace';
import { panelChangeSchema, type PanelChangeResult, type PanelError } from '../domain/interviews.ts';
import { queueInterviewerEmail } from './interviewerEmail.ts';

/** Refusals the person can act on, each with its own message; anything else is "That did not go through". */
const REFUSED: Partial<Record<string, PanelError>> = {
  already_on_panel: 'onPanel',
  interviewer_not_on_job: 'notOnJob',
  not_schedulable: 'changed',
  status_move: 'changed',
  time_in_past: 'changed',
  panel_last: 'panelLast',
  pending_not_found: 'changed',
};

/**
 * A round's panel (AIV-P1-281): "Add interviewer" (their own interview at the round's time, emailed as any interviewer,
 * AIV-P2-091) or "Not taking part" (that interview cancelled, so the round completes on the others). The interviews
 * module authorises it (admins and recruiters on the job; anyone else gets the 403 page) and audits who, when and why.
 * Logs ids and error names only.
 */
export async function changePanel(input: unknown): Promise<PanelChangeResult> {
  const parsed = panelChangeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'failed' };
  const { interviewId, interviewerUserId, invitationId, removeInvitationId, reason } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace((ctx) =>
      removeInvitationId
        ? getInterviews()
            .removePendingInterviewer(ctx, interviewId, removeInvitationId, reason)
            .then(() => null)
        : invitationId
          ? getInterviews().addInterviewer(ctx, interviewId, { invitationId, reason })
          : interviewerUserId
            ? getInterviews().addInterviewer(ctx, interviewId, { interviewerUserId, reason }, (added) =>
                queueInterviewerEmail(ctx, added),
              )
            : getInterviews()
                .withdrawInterviewer(ctx, interviewId, reason)
                .then(() => null),
    );
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof InterviewError) {
      if (error.code === 'interview_not_found') notFound();
      const refused = REFUSED[error.code];
      if (refused) {
        log.info({ area: 'interviews', 'error.code': error.code }, 'panel change refused');
        return { ok: false, error: refused };
      }
    }
    log.error(
      { area: 'interviews', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'panel change failed',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) forbidden();
  log.info(
    { area: 'interviews', interviewId },
    interviewerUserId || invitationId ? 'interviewer added' : 'interviewer withdrawn',
  );
  revalidatePath('/app', 'layout');
  return { ok: true };
}
