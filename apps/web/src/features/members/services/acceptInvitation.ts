'use server';

import { DISPLAY_NAME_MAX } from '@credalent/identity';
import { log } from '@credalent/observability';
import {
  invitesOwnerOf,
  WorkspaceError,
  WorkspacePausedError,
  type Invitation,
  type WorkspaceContext,
  type WorkspaceErrorCode,
} from '@credalent/workspaces';
import type { Route } from 'next';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { DESK, signInPath } from '@/features/sign-in/domain/signIn.ts';
import { getIdentity, getSessionUserId } from '@/server/auth';
import { queueApprovalRequest } from '@/features/rubric/server.ts';
import { queueInterviewerEmail } from '@/features/interviews/index.ts';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { sessionEntry } from '@/server/publicEntry';
import { getWorkspaces } from '@/server/workspace';
import { invitationToken, inviteQuery, WELCOME, type AcceptError, type AcceptState } from '../domain/accept.ts';

/** "Your name" on the join page (AIV-P2-217): asked only of an account with none, so absent or blank is no name. */
const joinName = z.string().trim().max(DISPLAY_NAME_MAX).nullable();

const ERRORS: Partial<Record<WorkspaceErrorCode, AcceptError>> = {
  invitation_invalid: 'invalid',
  invitation_email: 'otherEmail',
  already_member: 'alreadyMember',
};

/**
 * An accepted guest interviewer joins the rounds they were put on (AIV-P1-486). A one-job hiring-owner invitation (AIV-P1-280) makes its invitee that job's hiring owner as they accept, when the job
 * has none (AIV-P1-297): inviting was the recruiter's assignment. Any other invitation changes no job.
 */
async function onAccepted(ctx: WorkspaceContext, invitation: Invitation, typedName: string | null): Promise<void> {
  // The name the person typed on the join page (AIV-P2-217), then the one the inviter typed (AIV-P1-381), names a
  // person who has none yet; their own, from sign-in, is never replaced.
  for (const name of [typedName, invitation.name])
    if (name) await getIdentity().setDisplayName(ctx.userId, name, { tx: ctx.tx, onlyIfEmpty: true });
  // A guest interviewer put on a round before accepting joins it now (AIV-P1-486).
  if (invitation.role === 'interviewer')
    await getInterviews().activatePendingInterviewers(ctx, invitation.id, async (interviewId, addedBy) => {
      // A missing sender or interviewer never fails the acceptance (AIV-P1-E19). Ids only in the log.
      // shortcut: a SQL error inside the queue aborts the accept's transaction anyway (no savepoint), and an added-by
      // member who has since left sends nothing; wrap it in a savepoint if either shows up.
      try {
        await queueInterviewerEmail(ctx, interviewId, addedBy);
      } catch (error) {
        log.warn(
          { area: 'members', interviewId, 'error.type': error instanceof Error ? error.name : 'unknown' },
          'guest round email not queued',
        );
      }
    });
  const [jobId] = invitation.jobIds;
  if (!jobId || !invitesOwnerOf(invitation, jobId)) return;
  const assigned = await getJobs().assignInvitedOwner(ctx, jobId, {
    invitationId: invitation.id,
    invitedBy: invitation.invitedBy,
  });
  // A scoring guide waiting for approval goes to the new owner, as on an admin's assignment (AIV-P1-097).
  const waiting = assigned
    ? ((await getJobs().listRubricVersions(ctx, jobId)) ?? []).find((v) => v.status === 'awaiting_approval')
    : undefined;
  if (waiting) await queueApprovalRequest(ctx, waiting);
}

/**
 * "Join" on an invitation link (AIV-P1-003): session only, since the user is not a member yet. The signed-in user's
 * verified email (from identity, never the form) must be the invited one; the module then adds them with the invited
 * role and job grants, makes the workspace their active one and audits it, in one transaction; a job's invited hiring
 * owner becomes its owner there too (AIV-P1-297). The form may carry the person's name (AIV-P2-217), saved there too.
 * A success goes to the welcome step, whose address carries nothing.
 */
export const acceptInvitation = sessionEntry(
  "joins the workspace that invited the signed-in user's verified email",
  async (_previous: AcceptState, form: FormData): Promise<AcceptState> => {
    const token = invitationToken.safeParse(form.get('token'));
    if (!token.success) return { error: 'invalid' };
    const name = joinName.safeParse(form.get('name'));
    if (!name.success) return { error: 'name' };
    const userId = await getSessionUserId();
    if (!userId) redirect(signInPath('/invite', inviteQuery(token.data)) as Route);
    const user = await getIdentity().getUser(userId);
    if (!user) redirect(NO_ACCESS);
    try {
      await getWorkspaces().acceptInvitation({ userId, email: user.email }, token.data, (ctx, invitation) =>
        onAccepted(ctx, invitation, name.data),
      );
    } catch (error) {
      if (error instanceof WorkspacePausedError) return { error: 'paused' };
      const known = error instanceof WorkspaceError ? ERRORS[error.code] : undefined;
      if (known) return { error: known };
      log.error(
        { area: 'members-accept', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'accept failed',
      );
      return { error: 'failed' };
    }
    // The recruiter layout may have rendered the no-workspace page for this user; drop it so the shell renders.
    revalidatePath(DESK, 'layout');
    redirect(WELCOME);
  },
);
