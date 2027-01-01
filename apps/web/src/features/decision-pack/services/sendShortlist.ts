'use server';

import type { FeatureLock } from '@/features/shell/domain/featureLock.ts';
import { featureLock } from '@/server/features';
import { PackError, UNDO_MS } from '@credalent/decisions';
import { defaultLocale, getTranslations } from '@credalent/i18n';
import { log } from '@credalent/observability';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getIdentity } from '@/server/auth';
import { getDecisions } from '@/server/decisions';
import { env } from '@/server/env';
import { getEmailPreview, getNotifications, senderFor } from '@/server/notifications';
import { clientName, getWorkspaces, inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import type { EmailPreviewState } from '../domain/emailPreview.ts';
import { clientViewOf, sharePath, type ClientView, type PackPreview } from '../domain/pack.ts';
import {
  answerByChoices,
  reusablePackId,
  sendShortlistSchema,
  simpleViewOf,
  type SendResult,
  type SendShortlistInput,
  type SimpleView,
} from '../domain/send.ts';
import { previewIn } from './loadPack.ts';
import { shortlistIn } from './loadSendShortlist.ts';

const failed = (message: string, error: unknown) =>
  log.error({ area: 'decisions', 'error.type': error instanceof Error ? error.name : 'unknown' }, message);

/**
 * "Send to Huda" (AIV-P1-268), the only thing that shares: in one transaction, a pack of the ticked people (in rank
 * order, as the ranking has them now), the note, and one link per recipient whose view is the pack's preview with
 * Simple mode's figures, the answer-by day, the recruiter and whom they recommend (none unless they ticked it). Each email is queued not before the end of "Undo send";
 * the decisions module audits `pack.shared` last. All or nothing. With sending off here (OUTBOUND) nothing is queued,
 * no reminder is kept, and each link is returned once to copy. Admins and recruiters on the job (`pack.prepare`);
 * anyone else gets the 403 page. The token reaches the browser only in that answer; never a log (AGENTS.md 1.2).
 */
export async function sendShortlist(input: unknown): Promise<SendResult | FeatureLock> {
  const parsed = sendShortlistSchema.safeParse(input);
  if (!parsed.success) return { status: 'error', error: 'invalid' };
  const { jobId, recommended, recipients, answerBy, remind, reason } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx): Promise<SendResult | FeatureLock | NotFound> => {
      const draft = await draftShare(ctx, { ...parsed.data, recipientName: recipients[0]?.name ?? '' });
      if (!('preview' in draft)) return draft;
      const { packId, preview, branding, simple } = draft;
      const email = getNotifications();
      const sender = email && (await senderFor(ctx));
      const { links } = await getDecisions().sharePack(
        ctx,
        {
          packId,
          reason,
          recipients: recipients.map(({ name, email: address }) => ({
            name,
            email: address,
            // Only the people the recruiter chose read "Recommended" (AIV-P1-471); the module audits them with the share.
            view: { ...clientViewOf(preview, name, branding), simple, recommended },
          })),
          answerBy,
          // A reminder follows its email: with sending off there is none to follow.
          remind: remind && email !== null,
        },
        email && sender
          ? async (share, linkToken) => {
              await email.notifications.queueEmail(
                { tx: ctx.tx, workspaceId: ctx.workspaceId },
                {
                  template: 'pack-shared',
                  to: share.clientEmail,
                  causedBy: share.id,
                  sender,
                  notBefore: new Date(share.sharedAt.getTime() + UNDO_MS),
                  data: {
                    jobTitle: preview.job,
                    count: preview.members.length,
                    competencies: preview.competencies?.length ?? 0,
                    expiresAt: share.expiresAt,
                    link: `${email.origin}${sharePath(linkToken)}`,
                    answerBy,
                    recipientName: recipients.find((r) => r.email.toLowerCase() === share.clientEmail.toLowerCase())
                      ?.name,
                  },
                },
              );
            }
          : undefined,
      );
      // Each link once, to copy (AIV-P1-477); with sending off it is the only way the client gets it.
      const copied = links.map((l) => ({ client: l.clientName, url: `${env().AUTH_URL ?? ''}${sharePath(l.token)}` }));
      return { status: email ? 'sent' : 'linked', links: copied };
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof PackError) {
      if (error.code === 'job_not_found') notFound();
      if (error.code === 'raw_data_in_view') return { status: 'error', error: 'rawData' };
    }
    failed('shortlist send failed', error);
    return { status: 'error', error: 'failed' };
  }
  if (!result) forbidden();
  if ('missing' in result.value) notFound();
  if ('feature' in result.value) return result.value;
  if (result.value.status !== 'error') {
    log.info({ area: 'decisions', jobId, count: recipients.length }, 'shortlist sent');
    revalidatePath(`/app/jobs/${jobId}/pack`);
  }
  return result.value;
}

type NotFound = { missing: true };
type Drafted = {
  packId: string;
  preview: PackPreview;
  branding: Parameters<typeof clientViewOf>[2];
  simple: SimpleView;
};
type Draft = Pick<SendShortlistInput, 'jobId' | 'candidateIds' | 'answerBy' | 'note'> & { recipientName: string };

/**
 * What a send shares, before any link is made: the pack of the ticked people, its preview and Simple mode's figures. The
 * send and the recruiter's preview both read this, so the client gets the page the recruiter saw (AIV-P1-801). It writes
 * the pack and its note: the caller commits them (`sendShortlist`) or rolls them back (`previewShortlist`).
 */
async function draftShare(
  ctx: WorkspaceContext,
  { jobId, candidateIds, answerBy, note, recipientName }: Draft,
): Promise<Drafted | SendResult | FeatureLock | NotFound> {
  const timeZone = await workspaceTimeZone(ctx);
  const invalid: SendResult = { status: 'error', error: 'invalid' };
  // Only the days the page offers: in the workspace's calendar, from today.
  if (!answerByChoices(new Date(), timeZone).includes(answerBy)) return invalid;
  const header = await getJobs().getJobHeader(ctx, jobId);
  if (!header) return { missing: true };
  // The ranking now, so the order and the figures are the server's, never the browser's.
  const { rows: ranked, applicants, notAssessed } = await shortlistIn(ctx, jobId);
  // AIV-P5-043: the pack's own authorisation first, then the feature, before the pack is made or anything is sent.
  await getWorkspaces().authorize(ctx, 'pack.prepare', { jobId, clientId: header.job.clientId });
  const lock = await featureLock(ctx, 'packs.client');
  if (lock) return lock;
  const members = ranked.filter((r) => candidateIds.includes(r.candidateId));
  if (members.length !== new Set(candidateIds).size) return invalid;
  const t = await getTranslations(defaultLocale, timeZone);
  const agencyClient = await clientName(ctx, header.job.clientId);
  const decisions = getDecisions();
  // One pack (AIV-P1-477): the job's open, never-shared pack with exactly these people is the one sent.
  const packId =
    (await reusablePack(ctx, jobId, candidateIds)) ??
    (
      await decisions.createPack(ctx, {
        jobId,
        name: t('decisionPack.send.packName', { client: agencyClient ?? recipientName, date: new Date() }),
        members: members.map((m) => ({ candidateId: m.candidateId })),
        reason: t('decisionPack.send.reason'),
      })
    ).packId;
  if (note) await decisions.setPackNote(ctx, packId, note);
  const preview = await previewIn(ctx, jobId, packId);
  if (preview === 'notFound') return { missing: true };
  const me = await getIdentity().getUser(ctx.userId, ctx);
  return {
    packId,
    preview,
    branding: await getWorkspaces().getBranding(ctx),
    simple: simpleViewOf(
      {
        client: agencyClient,
        answerBy,
        // The display name only: an address would make the view unshareable (`raw_data_in_view`).
        recruiter: me?.displayName ?? '',
        applicants,
        notAssessed,
        location: header.job.location,
      },
      members,
    ),
  };
}

/** Carries a preview out of its transaction, which it rolls back. */
class RolledBack extends Error {
  readonly view: ClientView;
  constructor(view: ClientView) {
    super('preview only');
    this.view = view;
  }
}

const shape = sendShortlistSchema.shape;
const previewShareInput = z.strictObject({
  jobId: shape.jobId,
  candidateIds: shape.candidateIds,
  recommended: shape.recommended,
  answerBy: shape.answerBy,
  note: shape.note,
  recipientName: z.string().trim().max(120),
});

/**
 * "Preview as Huda" (AIV-P1-801): the view `sendShortlist` would store for the draft now, made by the same steps.
 * SAFETY: always thrown out of the transaction, so no pack, note, audit entry or event of it is kept, and no link or
 * email is made. Null when it could not be drawn. Access as `sendShortlist` (`pack.prepare`).
 */
export async function previewShortlist(input: unknown): Promise<ClientView | null> {
  const parsed = previewShareInput.safeParse(input);
  if (!parsed.success) return null;
  const { recommended, recipientName } = parsed.data;
  try {
    const result = await inActiveWorkspace(async (ctx) => {
      const draft = await draftShare(ctx, parsed.data);
      if (!('preview' in draft)) return null;
      const { preview, branding, simple } = draft;
      throw new RolledBack({ ...clientViewOf(preview, recipientName, branding), simple, recommended });
    });
    if (!result) forbidden();
    return null;
  } catch (error) {
    if (error instanceof RolledBack) return error.view;
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    failed('shortlist preview failed', error);
    return null;
  }
}

/** `reusablePackId` over the job's packs, each with whether any link was ever made for it. */
async function reusablePack(ctx: WorkspaceContext, jobId: string, candidateIds: string[]) {
  const decisions = getDecisions();
  const packs = [];
  for (const pack of await decisions.listPacks(ctx, jobId))
    packs.push({ ...pack, shared: (await decisions.listShares(ctx, pack.id)).length > 0 });
  const found = reusablePackId(packs, candidateIds);
  // A member merged since is stored under the id they joined with, which the shared view names: a new pack is made then.
  const members = found ? ((await decisions.getPack(ctx, found))?.members ?? []) : [];
  return members.every((m) => candidateIds.includes(m.candidateId)) ? found : null;
}

const previewInput = z.strictObject({
  jobId: z.uuid(),
  candidateIds: z.array(z.uuid()).min(1).max(50),
  recipientName: z.string().trim().max(120),
});
const DAY_MS = 86_400_000;

/**
 * The invitation email "Send to Huda" would queue (AIV-P1-551), rendered by the notifications module from the same
 * template and data as `sendShortlist`, branded with the workspace's colour and logo, for the preview-confirm card: the
 * first recipient's greeting, a placeholder link (no link exists before the send) and the expiry a link made now gets.
 * Writes, queues and sends nothing. `off` where email does not leave here (OUTBOUND) or the people are not on the
 * ranking. Access as `sendShortlist` (`pack.prepare`).
 */
export async function previewShortlistEmail(input: unknown): Promise<EmailPreviewState> {
  const parsed = previewInput.safeParse(input);
  const preview = getEmailPreview();
  if (!parsed.success || !preview || !getNotifications()) return { status: 'off' };
  const { jobId, candidateIds, recipientName } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx): Promise<EmailPreviewState> => {
      const header = await getJobs().getJobHeader(ctx, jobId);
      if (!header) return { status: 'off' };
      await getWorkspaces().authorize(ctx, 'pack.prepare', { jobId, clientId: header.job.clientId });
      const { rows } = await shortlistIn(ctx, jobId);
      const count = rows.filter((r) => candidateIds.includes(r.candidateId)).length;
      if (count !== new Set(candidateIds).size) return { status: 'off' };
      const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
      const days = (await getWorkspaces().getSettings(ctx)).clientShareLinkDays;
      const email = await preview.previewEmail(
        { tx: ctx.tx, workspaceId: ctx.workspaceId },
        'pack-shared',
        {
          jobTitle: header.job.title,
          count,
          competencies: rubric?.competencies.length ?? 0,
          // shortcut: the system clock, not the injected Clock port (AGENTS.md 3.9): it only labels the preview, the share stores its own; take both from one clock when the web app has a port.
          expiresAt: new Date(Date.now() + days * DAY_MS),
          link: `${preview.origin}${sharePath('preview')}`,
          ...(recipientName && { recipientName }),
        },
        await senderFor(ctx),
      );
      return { status: 'ready', email };
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    failed('shortlist email preview failed', error);
    return { status: 'off' };
  }
  if (!result) forbidden();
  return result.value;
}

const undoInput = z.strictObject({ jobId: z.uuid(), packId: z.uuid() });

/**
 * "Undo send" (AIV-P1-268): within its 30 seconds, every link of the send is revoked and its emails are cancelled
 * before they leave, audited `pack.share_undone` last, in one transaction. `expired` once the window has passed or an
 * email already left: nothing changes, and the page offers "Revoke link". Access as `sendShortlist`.
 */
export async function undoSend(input: unknown): Promise<'undone' | 'expired' | 'failed'> {
  const parsed = undoInput.safeParse(input);
  if (!parsed.success) return 'failed';
  const { jobId, packId } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      const email = getNotifications();
      await getDecisions().undoSend(
        ctx,
        packId,
        email
          ? (shareId) => email.notifications.cancelQueued({ tx: ctx.tx, workspaceId: ctx.workspaceId }, shareId)
          : undefined,
      );
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof PackError) {
      if (error.code === 'undo_expired') return 'expired';
      notFound();
    }
    failed('shortlist undo failed', error);
    return 'failed';
  }
  if (!result) forbidden();
  revalidatePath(`/app/jobs/${jobId}/pack`);
  return 'undone';
}
