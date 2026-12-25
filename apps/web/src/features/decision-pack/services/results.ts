'use server';

import { createHash, randomUUID } from 'node:crypto';
import { PackError } from '@credalent/decisions';
import { defaultLocale, getTranslations } from '@credalent/i18n';
import { resultsText } from '@credalent/notifications';
import { log } from '@credalent/observability';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getDecisions } from '@/server/decisions';
import { getEmailPreview, getNotifications, senderFor } from '@/server/notifications';
import { inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import {
  copyResultsSchema,
  resultsReport,
  sendResultsSchema,
  type CopyResultsResult,
  type ResultsError,
  type ResultsPreview,
  type SendResultsResult,
} from '../domain/resultsReport.ts';
import { resultsIn } from './loadPack.ts';

/**
 * The pack's report as it is now, once the decisions module says it may leave: the member may share packs on the job
 * (`pack.prepare`), the decisions are recorded, and neither the report nor a source it cites holds a file link or a
 * contact detail. `digest` names exactly this report.
 */
async function reportIn(ctx: WorkspaceContext, jobId: string, packId: string) {
  const pack = await resultsIn(ctx, jobId, packId);
  if (pack === 'notFound') throw new PackError('pack_not_found');
  const { decided } = pack;
  const report =
    decided && resultsReport({ ...pack, decided }, await getTranslations(defaultLocale, await workspaceTimeZone(ctx)));
  // The summaries with their quotes too: a source that quotes a phone number stops the send, though no quote is in it.
  const content = { report, summaries: pack.members.map((m) => m.summary) };
  await getDecisions().checkResults(ctx, packId, content);
  if (!report) throw new PackError('pack_not_ready');
  return { report, content, digest: createHash('sha256').update(JSON.stringify(report)).digest('hex') };
}

/** A refusal as the dialog words it; a member who may not share gets the 403 page, an unknown pack the 404. */
function refused(error: unknown, message: string): { status: 'error'; error: ResultsError } {
  unstable_rethrow(error);
  if (error instanceof ForbiddenError) forbidden();
  if (error instanceof PackError) {
    if (error.code === 'pack_not_found') notFound();
    if (error.code === 'pack_not_ready') return { status: 'error', error: 'notDecided' };
    if (error.code === 'raw_data_in_view') return { status: 'error', error: 'rawData' };
  }
  // The error's class only: its text could hold what was being sent (AGENTS.md 1.2).
  log.error({ area: 'decisions', 'error.type': error instanceof Error ? error.name : 'unknown' }, message);
  return { status: 'error', error: 'failed' };
}

const previewInput = z.strictObject({ jobId: z.uuid(), packId: z.uuid() });

/**
 * The preview of "Email the results" (AIV-P1-306): the exact report, its digest, and the id of the one send a confirm of
 * this preview makes. Writes and queues nothing.
 */
export async function previewResults(input: unknown): Promise<ResultsPreview> {
  const parsed = previewInput.safeParse(input);
  if (!parsed.success) return { status: 'error', error: 'failed' };
  const { jobId, packId } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      const built = await reportIn(ctx, jobId, packId);
      // The email as it leaves (AIV-P1-551), from the same template; rendered only, never queued.
      const preview = getNotifications() && getEmailPreview();
      const email = preview
        ? await preview.previewEmail(
            { tx: ctx.tx, workspaceId: ctx.workspaceId },
            'pack-results',
            built.report,
            await senderFor(ctx),
          )
        : null;
      return { ...built, email };
    });
  } catch (error) {
    return refused(error, 'pack results preview failed');
  }
  if (!result) forbidden();
  const { report, digest, email } = result.value;
  return { status: 'ready', report, digest, sendId: randomUUID(), email };
}

/**
 * "Send email", only from the person's confirm in the preview: the report is built again here, never taken from the
 * browser, and nothing is sent when it is not the one previewed (`changed`). One email per recipient and send id is
 * queued with replies to the sender, and the decisions module audits each last: all in one transaction, or none. A
 * repeated confirm queues and audits nothing more. Refused where email is off (OUTBOUND).
 */
export async function sendResults(input: unknown): Promise<SendResultsResult> {
  const parsed = sendResultsSchema.safeParse(input);
  if (!parsed.success) return { status: 'error', error: 'failed' };
  const { jobId, packId, digest, sendId, recipients } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx): Promise<SendResultsResult> => {
      const now = await reportIn(ctx, jobId, packId);
      // SAFETY: only what the person saw and confirmed leaves (AGENTS.md 1.5).
      if (now.digest !== digest) return { status: 'error', error: 'changed' };
      const email = getNotifications();
      if (!email) return { status: 'error', error: 'failed' };
      const sender = await senderFor(ctx);
      const scope = { tx: ctx.tx, workspaceId: ctx.workspaceId };
      await getDecisions().emailResults(ctx, { packId, sendId, recipients }, now.content, async ({ email: to }) =>
        (await email.notifications.hasQueued(scope, sendId, to))
          ? null
          : email.notifications.queueEmail(scope, {
              template: 'pack-results',
              to,
              causedBy: sendId,
              sender,
              data: now.report,
            }),
      );
      return { status: 'sent' };
    });
  } catch (error) {
    return refused(error, 'pack results email failed');
  }
  if (!result) forbidden();
  if (result.value.status === 'sent') {
    log.info({ area: 'decisions', packId, count: recipients.length }, 'pack results emailed');
    revalidatePath(`/app/jobs/${jobId}/packs/${packId}`);
  }
  return result.value;
}

/**
 * "Copy report", where email is off: the same text as the email's plain-text report, given out only when it is the one
 * previewed, and audited `pack.exported` first. Access and refusals as `sendResults`.
 */
export async function copyResults(input: unknown): Promise<CopyResultsResult> {
  const parsed = copyResultsSchema.safeParse(input);
  if (!parsed.success) return { status: 'error', error: 'failed' };
  const { jobId, packId, digest } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx): Promise<CopyResultsResult> => {
      const now = await reportIn(ctx, jobId, packId);
      if (now.digest !== digest) return { status: 'error', error: 'changed' };
      await getDecisions().exportResults(ctx, packId, now.content);
      return { status: 'copied', text: resultsText(now.report) };
    });
  } catch (error) {
    return refused(error, 'pack results copy failed');
  }
  if (!result) forbidden();
  return result.value;
}
