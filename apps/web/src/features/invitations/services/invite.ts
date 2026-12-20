'use server';

import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { IntakeError } from '@credalent/intake';
import { JobClosedError } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { getIntake } from '@/server/intake';
import { getEmailPreview, getNotifications, senderFor } from '@/server/notifications';
import { workspaceAction } from '@/server/workspace';
import {
  invitedPath,
  inviteTargetSchema,
  sendInviteSchema,
  type InviteError,
  type InvitePreview,
  type InviteSent,
} from '../domain/invitation.ts';

async function draft(ctx: WorkspaceContext, target: { personId: string; jobId: string }) {
  const found = await getIntake().previewInvitation(ctx, target);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const first = found.displayName.split(' ')[0];
  const values = { jobTitle: found.jobTitle };
  return {
    ...found,
    message: first ? t('invitations.message', { ...values, name: first }) : t('invitations.messageUnnamed', values),
    // Off (OUTBOUND), or with no address on record, the recruiter copies the link instead.
    channel: getNotifications() && found.email ? ('email' as const) : ('link' as const),
  };
}

// No job is named to the policy, so hiring owners and interviewers are refused before anything is read.
const preview = workspaceAction(
  'candidate.create',
  async (ctx, target: { personId: string; jobId: string }): Promise<InvitePreview> => {
    const { displayName, jobTitle, message, channel, replaces, invitationId } = await draft(ctx, target);
    return { ok: true, name: displayName, jobTitle, message, channel, replaces, invitationId };
  },
  { input: inviteTargetSchema },
);

const send = workspaceAction(
  'candidate.create',
  async (
    ctx,
    { message, channel, invitationId, ...target }: ReturnType<typeof sendInviteSchema.parse>,
  ): Promise<InviteSent> => {
    const current = await draft(ctx, target);
    if (current.channel !== channel) return { ok: false, error: 'changed' };
    const email = getNotifications();
    const origin = getEmailPreview()?.origin;
    if (!origin) return { ok: false, error: 'failed' };
    if (channel === 'link' || !email || !current.email) {
      const { token } = await getIntake().createInvitation(ctx, { ...target, invitationId });
      return { ok: true, channel: 'link', link: `${origin}${invitedPath(token)}`, message };
    }
    const to = current.email;
    // SAFETY: queued only here, from the person's "Send invitation" in the preview (AGENTS.md 1.5).
    await getIntake().createInvitation(ctx, { ...target, invitationId }, async (sent) => {
      await email.notifications.queueEmail(
        { tx: ctx.tx, workspaceId: ctx.workspaceId },
        {
          template: 'job-invitation',
          to,
          causedBy: sent.invitationId,
          sender: await senderFor(ctx),
          candidateId: target.personId,
          jobId: target.jobId,
          data: {
            jobTitle: current.jobTitle,
            message,
            expiresAt: sent.expiresAt,
            link: `${origin}${invitedPath(sent.token)}`,
            deleteUrl: email.notifications.deleteUrl(ctx.workspaceId, target.personId),
          },
        },
      );
    });
    return { ok: true, channel: 'email' };
  },
  { input: sendInviteSchema },
);

/** A refusal in words the preview can show; anything else is logged by its name only, never a value. */
function refused(error: unknown): { ok: false; error: InviteError } {
  unstable_rethrow(error);
  if (error instanceof ForbiddenError) forbidden();
  if (error instanceof JobClosedError) return { ok: false, error: 'closed' };
  const code = error instanceof IntakeError ? error.code : null;
  if (code === 'not_invitable') return { ok: false, error: 'not_invitable' };
  if (code === 'application_removed') return { ok: false, error: 'removed' };
  if (code === 'application_withdrawn') return { ok: false, error: 'withdrawn' };
  if (code === 'invitation_already_sent') return { ok: false, error: 'already_sent' };
  log.error(
    { area: 'invitations', 'error.type': error instanceof Error ? error.name : 'unknown' },
    'invitation not made',
  );
  return { ok: false, error: 'failed' };
}

/** "Invite to this role" (AIV-P2-023): the preview. Writes and sends nothing. */
export async function previewInvite(input: unknown): Promise<InvitePreview> {
  const parsed = inviteTargetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'changed' };
  return preview(parsed.data).catch(refused);
}

/** "Send invitation" or "Create link", only from the person's confirm in the preview. Admins and recruiters. */
export async function sendInvite(input: unknown): Promise<InviteSent> {
  const parsed = sendInviteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'changed' };
  return send(parsed.data).catch(refused);
}
