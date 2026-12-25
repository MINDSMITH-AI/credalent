import 'server-only';
import { joinPath } from '@credalent/interviews';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { getInterviews } from '@/server/interviews';
import { getCopyableTexts, senderFor } from '@/server/notifications';
import { getAudit } from '@/server/operator';
import { InvitationRefused, bookedInterview, invitationData } from './invitationSend.ts';
import { toInterviewRows } from './loadInterviews.ts';

// The candidate's interview page link and the invitation text to copy where Credalent's email is off (AIV-P1-307). The
// recruiter sends them from their own email. Server only: no 'use server', so it is not a server action of its own.

/**
 * Creates the interview's page link and the invitation text with that link and the delete-data link, for the person to
 * copy: the same checks as the send, bar the candidate's email address (none is needed), and only where sending is off,
 * so there is one way to invite in each environment. A new link revokes the old one. Audits
 * `interview.invitation_link_created` (whether it replaced a link) last: never the token, the link or the text. Only from
 * a person's confirm of the preview (AGENTS.md 1.5); nothing is queued.
 */
export async function createInvitationLink(
  ctx: WorkspaceContext,
  { interviewId, scheduledAt }: { interviewId: string; scheduledAt: string },
): Promise<{ url: string; text: string }> {
  // Null where email is on (the invitation is sent instead) and without the email key and public origin.
  const copy = getCopyableTexts();
  if (!copy) throw new InvitationRefused('failed');
  const { interview, at, job } = await bookedInterview(ctx, interviewId, scheduledAt);
  const interviewer = await getIdentity().getUser(interview.interviewerUserId, ctx);
  const [row] = await toInterviewRows(ctx, [interview], new Date());
  if (!interviewer || !row) throw new InvitationRefused('failed');
  const { token, replaced } = await getInterviews().issueCandidateLink(ctx, interviewId);
  const url = `${copy.origin}${joinPath(token)}`;
  const text = await copy.renderText(
    ctx,
    'interview-invitation',
    invitationData(
      { interview, at, job, interviewer, row },
      url,
      copy.deleteUrl(ctx.workspaceId, interview.candidateId),
    ),
    await senderFor(ctx),
  );
  // The audit entry is the last statement before commit (AGENTS.md 3.6).
  await getAudit().record(
    { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
    {
      action: 'interview.invitation_link_created',
      subject: { type: 'interview', id: interview.id },
      after: { replaced },
    },
  );
  return { url, text };
}
