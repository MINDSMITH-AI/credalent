'use server';

import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { IntakeError } from '@credalent/intake';
import { JobClosedError } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { citation } from '@/features/evidence-profile/domain/evidenceCards.ts';
import { getEvidence } from '@/server/evidence';
import { getFiles } from '@/server/files';
import { getIntake } from '@/server/intake';
import { jobAddedTo } from '@/server/reachJob';
import { getEmailPreview, getNotifications, senderFor } from '@/server/notifications';
import { workspaceAction, workspaceSteps } from '@/server/workspace';
import {
  invitedPath,
  inviteTargetSchema,
  sendInviteSchema,
  type InviteError,
  type InvitePreview,
  type InviteSent,
} from '../domain/invitation.ts';

/** The message: naming the work the draft cites (AIV-P2-157), or the fixed one. The greeting is code's, never the model's. */
async function messageFor(displayName: string, jobTitle: string, phrases: string[]) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const name = displayName.split(' ')[0];
  if (phrases.length === 0)
    return name ? t('invitations.message', { jobTitle, name }) : t('invitations.messageUnnamed', { jobTitle });
  const work = new Intl.ListFormat(defaultLocale, { type: 'conjunction' }).format(phrases);
  return name
    ? t('invitations.messageDrafted', { jobTitle, name, work })
    : t('invitations.messageDraftedUnnamed', { jobTitle, work });
}

async function current(ctx: WorkspaceContext, target: { personId: string; jobId: string }) {
  const found = await getIntake().previewInvitation(ctx, target);
  return {
    ...found,
    // Off (OUTBOUND), or with no address on record, the recruiter copies the link instead.
    channel: getNotifications() && found.email ? ('email' as const) : ('link' as const),
  };
}

// The role is checked with no job, so hiring owners and interviewers are refused before anything is read; a recruiter
// in a group names the job invited to, which they must work on (ADR-029 point 11).
const preview = workspaceAction(
  'candidate.create',
  async (ctx, target: { personId: string; jobId: string }) => {
    const { displayName, jobTitle, channel, replaces, invitationId } = await current(ctx, target);
    return { ok: true as const, name: displayName, jobTitle, channel, replaces, invitationId };
  },
  { input: inviteTargetSchema, resource: jobAddedTo },
);

const send = workspaceAction(
  'candidate.create',
  async (
    ctx,
    { message, channel, invitationId, ...target }: ReturnType<typeof sendInviteSchema.parse>,
  ): Promise<InviteSent> => {
    const found = await current(ctx, target);
    if (found.channel !== channel) return { ok: false, error: 'changed' };
    const email = getNotifications();
    const origin = getEmailPreview()?.origin;
    if (!origin) return { ok: false, error: 'failed' };
    if (channel === 'link' || !email || !found.email) {
      const { token } = await getIntake().createInvitation(ctx, { ...target, invitationId });
      return { ok: true, channel: 'link', link: `${origin}${invitedPath(token)}`, message };
    }
    const to = found.email;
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
            jobTitle: found.jobTitle,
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
  { input: sendInviteSchema, resource: jobAddedTo },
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

/** The preview, then its message drafted from the person's cited work with no transaction open (AIV-P1-169). */
async function drafted(target: { personId: string; jobId: string }): Promise<InvitePreview> {
  const found = await preview(target);
  const { works, failed } = await getEvidence().draftInvitation(workspaceSteps(), {
    candidateId: target.personId,
    jobId: target.jobId,
  });
  const files = getFiles() !== null;
  const cited = new Map(works.flatMap((w) => w.items).map((i) => [i.id, i]));
  return {
    ...found,
    message: await messageFor(
      found.name,
      found.jobTitle,
      works.map((w) => w.phrase),
    ),
    sources: [...cited.values()].map(({ id, source, excerptSpan }) => ({
      id,
      text: citation(source, excerptSpan),
      href: source.url ?? (files && source.blobFileId ? `/api/files/${source.blobFileId}/link` : null),
    })),
    draftFailed: failed,
  };
}

/** "Invite to this role" (AIV-P2-023): the preview. Writes and sends nothing. */
export async function previewInvite(input: unknown): Promise<InvitePreview> {
  const parsed = inviteTargetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'changed' };
  return drafted(parsed.data).catch(refused);
}

/** "Send invitation" or "Create link", only from the person's confirm in the preview. Admins and recruiters. */
export async function sendInvite(input: unknown): Promise<InviteSent> {
  const parsed = sendInviteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'changed' };
  return send(parsed.data).catch(refused);
}
