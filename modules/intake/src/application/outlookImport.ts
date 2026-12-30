// "Link an Outlook folder" (AIV-P2-174, ADR-034): a recruiter picks one folder of their own mailbox for a job, sees how
// many emails in it have attachments, confirms, and the worker files each attachment as a channel arrival. Microsoft is
// asked between short transactions. Only the linked folder is ever asked for, and never a body, subject or sender.
import { createHash } from 'node:crypto';
import type { limiter, Steps } from '@credalent/db/consumer';
import type { Tx } from '@credalent/db';
import {
  JOBS_IN_REACH,
  type Action,
  type InWorkspace,
  type JobResource,
  type WorkspaceContext,
} from '@credalent/workspaces';
import { z } from 'zod';
import { IntakeError } from '../domain/application.ts';
import { CHANNEL_DAILY_CAP, CHANNEL_WORDING_KEY } from '../domain/channel.ts';
import {
  fitFileName,
  OUTLOOK_FOLDER_ID,
  OutlookMailError,
  renewalDue,
  SUBSCRIPTION_MS,
  type OutlookLink,
  type OutlookProblem,
} from '../domain/outlook.ts';
import type { ChannelUseCases } from './channels.ts';
import type { InTx, OutlookAccess, OutlookStatus } from './outlook.ts';

/** Links over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type OutlookLinkStore = {
  find(workspaceId: string, jobId: string): Promise<OutlookLink | null>;
  insert(link: OutlookLink): Promise<void>;
  /** Writes `change` only while the cursor is still `from` and the member the same; false otherwise. */
  advance(link: OutlookLink, change: Partial<OutlookLink>): Promise<boolean>;
  /** Saved only while the link holds the subscription it was read with, whatever the cursor has done since. */
  saveSubscription(link: OutlookLink, made: { subscriptionId: string; subscriptionExpiresAt: Date }): Promise<boolean>;
  remove(workspaceId: string, jobId: string): Promise<void>;
  /** What the job's Outlook arrivals since `since` came to. */
  arrived(workspaceId: string, jobId: string, since: Date): Promise<{ added: number; listed: number }>;
};

export type OutlookFolder = { id: string; path: string };
export type OutlookAttachment = { id: string; name: string; kind: 'file' | 'item' | 'link'; inline: boolean };

/** Microsoft Graph's mail, read only (infrastructure/outlookMail.ts); every test stubs it. Throws `OutlookMailError`. */
export type OutlookMail = {
  folders(token: string): Promise<OutlookFolder[]>;
  folder(token: string, folderId: string): Promise<{ name: string; emailsWithAttachments: number }>;
  /** One page of what was added to the folder since `cursor` (null: everything in it). */
  page(
    token: string,
    folderId: string,
    cursor: string | null,
  ): Promise<{ withAttachments: string[]; cursor: string; more: boolean }>;
  attachments(token: string, folderId: string, messageId: string): Promise<OutlookAttachment[]>;
  subscribe(
    token: string,
    folderId: string,
    notice: { url: string; clientState: string; expiresAt: Date },
  ): Promise<{ id: string; expiresAt: Date }>;
  renew(token: string, subscriptionId: string, expiresAt: Date): Promise<Date>;
  unsubscribe(token: string, subscriptionId: string): Promise<void>;
  /** At most `maxBytes + 1` bytes, so a file over the limit is seen as one. */
  content(token: string, folderId: string, messageId: string, attachmentId: string, maxBytes: number): Promise<Buffer>;
};

export type OutlookProblemAnswer = { problem: 'not_connected' | 'unreachable' | 'folder_gone' };

export type JobOutlook = {
  connection: OutlookStatus;
  link: null | {
    /** The member's own mailbox; a colleague's folder name is not shown. */
    mine: boolean;
    folderName: string | null;
    importing: boolean;
    processed: number;
    total: number;
    added: number;
    listed: number;
    problem: OutlookProblem | null;
    lastCheckedAt: Date | null;
  };
};

/** Work done once the transaction that asked for it committed: Microsoft is never asked inside one. */
export type AfterCommit = () => Promise<void>;

type FolderPorts = {
  linksFor(tx: Tx): OutlookLinkStore;
  authorize(ctx: WorkspaceContext, action: Action, resource?: typeof JOBS_IN_REACH): Promise<void>;
  jobResource(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
  /** `addingTo`: admins and recruiters, on a job they work on. */
  onJob(ctx: WorkspaceContext, jobId: string): Promise<unknown>;
  status(ctx: WorkspaceContext): Promise<OutlookStatus>;
  access(inTx: InTx, workspaceId: string, userId: string): Promise<OutlookAccess>;
  mail: OutlookMail;
  setChannel: ChannelUseCases['setChannel'];
  /** Removes the caller's own subscriptions with their own token, after commit. */
  unsubscribe(ctx: WorkspaceContext, subscriptionIds: string[]): Promise<AfterCommit>;
  publishSync(tx: Tx, workspaceId: string, jobId: string, at: Date): Promise<void>;
  now(): Date;
};

const folderIdSchema = z.string().max(600).regex(OUTLOOK_FOLDER_ID);
const linkSchema = z.strictObject({
  jobId: z.uuid(),
  folderId: folderIdSchema,
  rightToProcessConfirmed: z.literal(true),
  wordingKey: z.literal(CHANNEL_WORDING_KEY),
});
export type LinkFolderInput = z.input<typeof linkSchema>;

const problemOf = (error: unknown): OutlookProblemAnswer => {
  if (!(error instanceof OutlookMailError)) throw error;
  return { problem: error.kind === 'gone' ? 'folder_gone' : 'unreachable' };
};

export function outlookFolderUseCases(ports: FolderPorts) {
  const { linksFor, access, mail, now } = ports;

  /** Asks Microsoft with the member's own token, after the job check, with no transaction open. */
  async function withMailbox<T>(
    inWorkspace: InWorkspace,
    jobId: string,
    ask: (token: string) => Promise<T>,
  ): Promise<T | OutlookProblemAnswer> {
    const { workspaceId, userId } = await inWorkspace(async (ctx) => {
      await ports.onJob(ctx, jobId);
      return ctx;
    });
    // SAFETY: always the caller's own connection. mutation check: took the link's or another user's id here ->
    // outlook-import.test.ts "Outlook not connected" failed
    const granted = await access((work) => inWorkspace((ctx) => work(ctx.tx)), workspaceId, userId);
    if (typeof granted === 'string') return { problem: granted === 'failed' ? 'unreachable' : 'not_connected' };
    try {
      return await ask(granted.token);
    } catch (error) {
      return problemOf(error);
    }
  }

  return {
    /** The job's Outlook card. Admins and recruiters. */
    async jobOutlook(ctx: WorkspaceContext, jobId: string): Promise<JobOutlook> {
      await ports.authorize(ctx, 'file.download', JOBS_IN_REACH);
      if (!(await ports.jobResource(ctx, jobId))) throw new IntakeError('job_not_found');
      const connection = await ports.status(ctx);
      const store = linksFor(ctx.tx);
      const link = await store.find(ctx.workspaceId, jobId);
      if (!link) return { connection, link: null };
      const mine = link.userId === ctx.userId;
      return {
        connection,
        link: {
          mine,
          folderName: mine ? link.folderName : null,
          importing: !link.importedAt,
          processed: Math.min(link.processedEmails, link.totalEmails),
          total: link.totalEmails,
          ...(await store.arrived(ctx.workspaceId, jobId, link.linkedAt)),
          problem: link.problem,
          lastCheckedAt: link.lastCheckedAt,
        },
      };
    },

    listOutlookFolders: (inWorkspace: InWorkspace, jobId: string) =>
      withMailbox(inWorkspace, jobId, async (token) => ({ folders: await mail.folders(token) })),

    /** The preview: the folder's name and count. Nothing is imported or read beyond them. */
    previewOutlookFolder: (inWorkspace: InWorkspace, jobId: string, folderId: string) =>
      withMailbox(inWorkspace, jobId, async (token) => ({
        ...(await mail.folder(token, folderIdSchema.parse(folderId))),
        dailyCap: CHANNEL_DAILY_CAP,
      })),

    /**
     * Links the folder under the recruiter's standing confirmation and queues the first import. The name is Graph's, not
     * the browser's. A job has one folder; stop it before linking another.
     */
    async linkOutlookFolder(
      inWorkspace: InWorkspace,
      raw: LinkFolderInput,
    ): Promise<OutlookProblemAnswer | { problem: 'already_linked' } | null> {
      const input = linkSchema.parse(raw);
      const found = await withMailbox(inWorkspace, input.jobId, (token) => mail.folder(token, input.folderId));
      if ('problem' in found) return found;
      return inWorkspace(async (ctx) => {
        await ports.onJob(ctx, input.jobId);
        const store = linksFor(ctx.tx);
        if (await store.find(ctx.workspaceId, input.jobId)) return { problem: 'already_linked' } as const;
        await store.insert({
          workspaceId: ctx.workspaceId,
          jobId: input.jobId,
          userId: ctx.userId,
          folderId: input.folderId,
          folderName: found.name,
          linkedAt: now(),
          cursor: null,
          totalEmails: found.emailsWithAttachments,
          processedEmails: 0,
          importedAt: null,
          lastCheckedAt: null,
          problem: null,
          subscriptionId: null,
          subscriptionExpiresAt: null,
        });
        await ports.publishSync(ctx.tx, ctx.workspaceId, input.jobId, now());
        // Last: it refuses a closed job (rolling the link back) and writes the audit entry.
        await ports.setChannel(ctx, {
          jobId: input.jobId,
          channel: 'outlook',
          enabled: true,
          rightToProcessConfirmed: input.rightToProcessConfirmed,
          wordingKey: input.wordingKey,
        });
        return null;
      });
    },

    /**
     * "Stop importing": the link goes and the channel is off. Run what it returns after commit: it removes the owner's
     * subscription. A colleague may stop it too; the owner's token is not used, and the subscription lapses.
     */
    async unlinkOutlookFolder(ctx: WorkspaceContext, jobId: string): Promise<AfterCommit> {
      await ports.onJob(ctx, jobId);
      const store = linksFor(ctx.tx);
      const link = await store.find(ctx.workspaceId, jobId);
      const own = link?.userId === ctx.userId && link.subscriptionId ? [link.subscriptionId] : [];
      const cleanup = await ports.unsubscribe(ctx, own);
      await store.remove(ctx.workspaceId, jobId);
      await ports.setChannel(ctx, { jobId, channel: 'outlook', enabled: false });
      return cleanup;
    },
  };
}

export type OutlookSyncPorts = {
  linksFor(tx: Tx): OutlookLinkStore;
  /** `channelContextAsSystem`: the system's recruiter context; null when the workspace is gone. */
  context(tx: Tx, workspaceId: string): Promise<WorkspaceContext | null>;
  jobResource(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
  /** Still an admin or recruiter who works on the job. */
  mayFile(tx: Tx, workspaceId: string, userId: string, job: JobResource): Promise<boolean>;
  intake: Pick<ChannelUseCases, 'jobChannels' | 'receiveChannelArrival'>;
  access(inTx: InTx, workspaceId: string, userId: string): Promise<OutlookAccess>;
  mail: OutlookMail;
  publishSync(tx: Tx, workspaceId: string, jobId: string, at: Date, retry?: boolean): Promise<void>;
  /** Where Graph posts what changed; undefined where Microsoft cannot reach the app, and the sweep alone reads. */
  webhook?: {
    url(workspaceId: string, jobId: string): string;
    clientState(workspaceId: string, jobId: string): string;
  };
  /** The worker's slots, taken only while a file is stored: a slow mailbox must not hold one (AIV-P1-552). */
  slots: ReturnType<typeof limiter>;
  maxBytes: number;
  now(): Date;
};

/** One attachment of one message of one job: opaque, and the same on every retry. */
const externalId = (jobId: string, messageId: string, attachmentId: string) =>
  `${jobId}:${createHash('sha256').update(`${messageId}:${attachmentId}`).digest('hex')}`;

/** The link moved or ended while it was being read: this run stops. */
class Superseded extends Error {}

/**
 * Reads one page of a linked folder and files its attachments, then queues the next page. Safe to repeat: an attachment
 * is taken once, and the cursor moves only from where it was read.
 */
export async function syncOutlookFolder(
  ports: OutlookSyncPorts,
  steps: Steps,
  workspaceId: string,
  jobId: string,
): Promise<void> {
  const { linksFor, mail, intake, now } = ports;

  /** The link, while it may be read; `ownerOut` when only its owner no longer may, which the job says. */
  const readable = async (tx: Tx) => {
    const link = await linksFor(tx).find(workspaceId, jobId);
    const ctx = link && (await ports.context(tx, workspaceId));
    if (!link || !ctx || ctx.status !== 'active') return null;
    const job = await ports.jobResource(ctx, jobId);
    // SAFETY: mutation check: dropped `mayFile` -> outlook-import.test.ts "no longer works on the job" failed; dropped
    // the channel switch -> "turned off" failed
    if (!job) return null;
    const ownerOut = !(await ports.mayFile(tx, workspaceId, link.userId, job));
    if (!(await intake.jobChannels(ctx, jobId)).on.includes('outlook')) return null;
    return { link, ctx, ownerOut };
  };

  const found = await steps.read(readable);
  if (!found) return;
  const { link, ownerOut } = found;

  /** Records how this run ended; `retryAt` queues it again. */
  const stop = (problem: OutlookProblem, retryAt?: Date) =>
    steps.write(async (tx) => {
      if (!(await linksFor(tx).advance(link, { problem }))) return;
      if (retryAt) await ports.publishSync(tx, workspaceId, jobId, retryAt, true);
    });
  const later = (seconds: number) => new Date(now().getTime() + seconds * 1000);

  // SAFETY: mutation check: dropped this -> outlook-import.test.ts "and the job says so" failed
  if (ownerOut) return stop('owner_unavailable');

  const granted = await ports.access((work) => steps.read(work), workspaceId, link.userId);
  if (granted === 'none') return;
  if (granted === 'reconnect') return stop('reconnect');
  if (granted === 'failed') return stop('unreachable', later(300));
  const { token } = granted;

  /**
   * Makes or renews the folder's subscription. False when mail is no longer announced: it lapsed and Microsoft would not
   * make another. The folder is still read (the sweep), and the job says so rather than look as if all is well.
   */
  async function subscribed(): Promise<boolean> {
    const { webhook } = ports;
    if (!webhook || !renewalDue(link.subscriptionExpiresAt, now())) return true;
    const expiresAt = new Date(now().getTime() + SUBSCRIPTION_MS);
    const create = () =>
      mail.subscribe(token, link.folderId, {
        url: webhook.url(workspaceId, jobId),
        clientState: webhook.clientState(workspaceId, jobId),
        expiresAt,
      });
    try {
      let id = link.subscriptionId;
      let until: Date | null = null;
      if (id) {
        try {
          until = await mail.renew(token, id, expiresAt);
        } catch (error) {
          if (!(error instanceof OutlookMailError && error.kind === 'gone')) throw error;
        }
      }
      let created = false;
      if (!id || !until) {
        // shortcut: if Microsoft refuses a second subscription for a folder linked to two jobs (409), that job is read
        // by the sweep alone, every 15 minutes, and says nothing; subscribe once per folder if that delay matters.
        ({ id, expiresAt: until } = await create());
        created = true;
      }
      const kept = await steps.read((tx) =>
        linksFor(tx).saveSubscription(link, { subscriptionId: id, subscriptionExpiresAt: until }),
      );
      // The link ended, or another run subscribed first: only what this run made is taken back.
      // SAFETY: mutation check: dropped this unsubscribe -> outlook-import.test.ts "only the one the link holds" failed
      if (!kept && created) await mail.unsubscribe(token, id);
      return true;
    } catch (error) {
      if (!(error instanceof OutlookMailError)) throw error;
      // Busy or down says nothing about the subscription, and neither does a 409 (another job holds the folder's one),
      // which reconnecting cannot fix: the next run asks again.
      if (error.kind === 'busy' || error.kind === 'conflict') return true;
      return !link.subscriptionExpiresAt || link.subscriptionExpiresAt > now();
    }
  }

  const announced = await subscribed();

  /** One arrival in a transaction of its own, only while the link is still this one. It writes to Blob inside it. */
  const file = (arrival: { externalId: string; fileName: string; data: Buffer }) =>
    ports.slots(() =>
      steps.read(async (tx) => {
        const current = await readable(tx);
        // SAFETY: mutation check: dropped this comparison -> outlook-import.test.ts "stopped while it is read" failed
        if (
          !current ||
          current.ownerOut ||
          current.link.folderId !== link.folderId ||
          current.link.userId !== link.userId
        )
          throw new Superseded();
        await intake
          .receiveChannelArrival(current.ctx, {
            jobId,
            channel: 'outlook',
            ...arrival,
            data: new Uint8Array(arrival.data),
          })
          .catch((error: unknown) => {
            // shortcut: an attachment whose content changed under the same id keeps its first version and is not listed
            // under Needs review, which has no reason for it; add one if Microsoft is ever seen to do this.
            // Skipped, or its page would be read for ever.
            if (!(error instanceof IntakeError && error.code === 'idempotency_conflict')) throw error;
          });
      }),
    );

  try {
    // SAFETY: only the linked folder's id reaches Microsoft. mutation check: read `inbox` instead ->
    // outlook-import.test.ts "Only the chosen folder" failed
    const page = await mail.page(token, link.folderId, link.cursor);
    for (const messageId of page.withAttachments) {
      try {
        for (const attachment of await mail.attachments(token, link.folderId, messageId)) {
          // shortcut: a picture placed in the message (a signature logo) is skipped, so a CV pasted inline is too.
          if (attachment.inline) continue;
          const isFile = attachment.kind === 'file';
          await file({
            externalId: externalId(jobId, messageId, attachment.id),
            // An attached email's name is its subject, which is not kept.
            fileName: isFile ? fitFileName(attachment.name) : `attached-${attachment.kind}`,
            data: isFile
              ? await mail.content(token, link.folderId, messageId, attachment.id, ports.maxBytes)
              : Buffer.alloc(0),
          });
        }
      } catch (error) {
        // Moved or deleted since the page listed it.
        if (!(error instanceof OutlookMailError && error.kind === 'gone')) throw error;
      }
    }
    await steps.write(async (tx) => {
      const moved = await linksFor(tx).advance(link, {
        cursor: page.cursor,
        processedEmails: link.importedAt ? link.processedEmails : link.processedEmails + page.withAttachments.length,
        importedAt: link.importedAt ?? (page.more ? null : now()),
        lastCheckedAt: page.more ? link.lastCheckedAt : now(),
        // SAFETY: mutation check: wrote null -> outlook-import.test.ts "cannot be remade" failed
        problem: announced ? null : 'reconnect',
      });
      if (moved && page.more) await ports.publishSync(tx, workspaceId, jobId, now());
    });
  } catch (error) {
    if (error instanceof Superseded) return;
    // The switch went off or the job closed between the check and the write.
    if (error instanceof IntakeError && ['channel_off', 'job_closed'].includes(error.code)) return;
    if (!(error instanceof OutlookMailError)) throw error;
    if (error.kind === 'gone') return stop('folder_gone');
    // Stale with no cursor to forget would be asked again at once, for ever: it waits like any other failure.
    if (error.kind === 'stale' && link.cursor !== null) {
      // Microsoft no longer knows the cursor: start again, which files nothing twice.
      // Delayed: a later page that is always stale would otherwise start again with no pause.
      return steps.write(async (tx) => {
        if (await linksFor(tx).advance(link, { cursor: null }))
          await ports.publishSync(tx, workspaceId, jobId, later(300), true);
      });
    }
    return stop('unreachable', later(error.retryAfterSeconds));
  }
}
