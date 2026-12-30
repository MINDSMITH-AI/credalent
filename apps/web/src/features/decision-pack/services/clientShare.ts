'use server';

import type { FeatureLock } from '@/features/shell/domain/featureLock.ts';
import { featureLock } from '@/server/features';
import { auditReasonSchema } from '@credalent/audit';
import { PackError } from '@credalent/decisions';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getDecisions } from '@/server/decisions';
import { env } from '@/server/env';
import { getNotifications, senderFor } from '@/server/notifications';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { clientViewOf, shareInputSchema, sharePath, type ShareResult } from '../domain/pack.ts';
import { previewIn } from './loadPack.ts';

const failed = (message: string, error: unknown) =>
  log.error({ area: 'decisions', 'error.type': error instanceof Error ? error.name : 'unknown' }, message);

/**
 * "Send link" in "Share pack" (AIV-P2-013, AIV-P1-218), only from the person's confirm in the preview: the pack as
 * "Preview the client view" shows it, with its recorded decisions, is stored with one new link per recipient (1 to 10),
 * each recipient's email is queued in the same transaction, and the decisions module audits each share last: all of
 * them or none. With sending off here (OUTBOUND) nothing is queued and each link is returned once to copy. Admins and recruiters on the job (the module's `pack.prepare`); anyone else gets the 403 page.
 * The token reaches the browser only in that answer; never a log (AGENTS.md 1.2).
 */
export async function shareWithClient(input: unknown): Promise<ShareResult | FeatureLock> {
  const parsed = shareInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'error', error: 'invalid' };
  const { jobId, packId, recipients, reason } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx): Promise<ShareResult | FeatureLock | 'notFound'> => {
      const preview = await previewIn(ctx, jobId, packId);
      if (preview === 'notFound') return 'notFound';
      // AIV-P5-043: after the pack's own authorisation (`previewIn`), before anything is stored or sent.
      const lock = await featureLock(ctx, 'packs.client');
      if (lock) return lock;
      const branding = await getWorkspaces().getBranding(ctx);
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
            view: clientViewOf(preview, name, branding),
          })),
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
                  data: {
                    jobTitle: preview.job,
                    count: preview.members.length,
                    competencies: preview.competencies?.length ?? 0,
                    expiresAt: share.expiresAt,
                    link: `${email.origin}${sharePath(linkToken)}`,
                    decided: preview.decided !== null,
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
      if (error.code === 'pack_not_found') notFound();
      if (error.code === 'raw_data_in_view') return { status: 'error', error: 'rawData' };
    }
    failed('pack share failed', error);
    return { status: 'error', error: 'failed' };
  }
  if (!result) forbidden();
  if (result.value === 'notFound') notFound();
  if ('feature' in result.value) return result.value;
  log.info({ area: 'decisions', packId, count: recipients.length }, 'pack shared');
  revalidatePath(`/app/jobs/${jobId}/packs/${packId}`);
  return result.value;
}

const revokeInput = z.strictObject({ jobId: z.uuid(), packId: z.uuid(), shareId: z.uuid() });
/** "Issue a new link" with the person's reason, its audit note (AIV-P1-517). */
const reissueInput = revokeInput.extend({ reason: auditReasonSchema });

/**
 * "Revoke link" (AIV-P2-013): the link opens nothing from now on, audited by the decisions module. Access as
 * `shareWithClient`. False when it did not go through.
 */
export async function revokeClientLink(input: unknown): Promise<boolean> {
  const parsed = revokeInput.safeParse(input);
  if (!parsed.success) return false;
  const { jobId, packId, shareId } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace((ctx) => getDecisions().revokeShare(ctx, shareId));
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof PackError) notFound();
    failed('client link revoke failed', error);
    return false;
  }
  if (!result) forbidden();
  revalidatePath(`/app/jobs/${jobId}/packs/${packId}`);
  return true;
}

/**
 * "Issue a new link" (AIV-P1-477), from the person's confirm: the link gets a new token and the old one opens nothing,
 * audited by the decisions module. The new link is returned once, to copy; never logged. Access as `revokeClientLink`;
 * refused on a closed job. Null when it did not go through (the link ended meanwhile, or it failed); the lock when the
 * plan has no client page.
 */
export async function reissueClientLink(input: unknown): Promise<string | FeatureLock | null> {
  const parsed = reissueInput.safeParse(input);
  if (!parsed.success) return null;
  const { jobId, packId, shareId, reason } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      // `listShares` authorises the pack (`pack.prepare`) before the feature is asked; the reissue authorises again.
      await getDecisions().listShares(ctx, packId);
      return (await featureLock(ctx, 'packs.client')) ?? getDecisions().reissueShareLink(ctx, shareId, reason);
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof PackError && error.code === 'share_not_found') notFound();
    if (!(error instanceof PackError)) failed('client link reissue failed', error);
    return null;
  }
  if (!result) forbidden();
  if ('feature' in result.value) return result.value;
  revalidatePath(`/app/jobs/${jobId}/packs/${packId}`);
  revalidatePath(`/app/jobs/${jobId}/pack`);
  return `${env().AUTH_URL ?? ''}${sharePath(result.value.token)}`;
}
