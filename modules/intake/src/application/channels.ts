// CVs that arrive with nobody at the screen (AIV-P2-167, AIV-P2-168, AIV-P2-170): the channel switch with its standing
// right-to-process confirmation, the one use case every channel files through, and the job's Needs review list.
import { createHash } from 'node:crypto';
import type { Tx } from '@credalent/db';
import { JobClosedError } from '@credalent/jobs';
import { JOBS_IN_REACH, type Action, type JobResource, type WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { IntakeError, wordingVersion, type ImportBatch, type Source } from '../domain/application.ts';
import { addingTo } from './applications.ts';
import {
  ADDABLE_REASONS,
  CHANNEL_DAILY_CAP,
  CHANNEL_SOURCE,
  CHANNEL_WORDING_KEY,
  CHANNELS,
  classifyAttachment,
  ERASED_SHA256,
  MAX_ADD_WAITING,
  SCAN_OVERDUE_MS,
  type ArrivalStatus,
  type Channel,
  type ReviewReason,
} from '../domain/channel.ts';
import { dayStart } from '../domain/day.ts';

export type ChannelSwitch = {
  workspaceId: string;
  jobId: string;
  channel: Channel;
  enabled: boolean;
  /** The last confirmation, kept when the channel is turned off. */
  confirmedBy: string;
  confirmedAt: Date;
  wordingKey: string;
  wordingVersion: string;
};

/** One attachment that arrived. `fileName` is candidate data: the database only, never logged (AGENTS.md 1.2). */
export type Arrival = {
  id: string;
  workspaceId: string;
  jobId: string;
  channel: Channel;
  /** The sender's id for this file: a message and attachment id, or an API key, job and Idempotency-Key. */
  externalId: string;
  status: ArrivalStatus;
  reason: ReviewReason | null;
  /** The stored upload; null when the bytes were never stored. */
  fileId: string | null;
  sha256: string;
  /** Cleared once filed (the file keeps it) or dismissed. */
  fileName: string | null;
  fileType: string;
  sizeBytes: number;
  receivedAt: Date;
  /** Set when it was taken under the daily cap: what the cap counts. */
  acceptedAt: Date | null;
  /** The application source it was filed as. */
  sourceId: string | null;
};

/** The store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type ChannelStore = {
  /** Holds the job's channels until commit, so two arrivals, or an arrival and a switch, take turns. */
  lockJob(workspaceId: string, jobId: string): Promise<void>;
  switches(workspaceId: string, jobId: string): Promise<ChannelSwitch[]>;
  saveSwitch(row: ChannelSwitch): Promise<void>;
  findArrival(workspaceId: string, channel: Channel, externalId: string): Promise<Arrival | null>;
  getArrival(workspaceId: string, arrivalId: string): Promise<Arrival | null>;
  /** The arrivals of a stored file. */
  arrivalsOfFile(workspaceId: string, fileId: string): Promise<Arrival[]>;
  insertArrival(row: Arrival): Promise<void>;
  updateArrival(
    workspaceId: string,
    arrivalId: string,
    change: Partial<Pick<Arrival, 'status' | 'reason' | 'fileName' | 'sourceId'>>,
  ): Promise<void>;
  countAcceptedSince(workspaceId: string, jobId: string, since: Date): Promise<number>;
  /** The job's Needs review list, newest first: `review`, and `waiting` since before `overdue`. */
  listReview(workspaceId: string, jobId: string, overdue: Date): Promise<Arrival[]>;
};

export type ChannelPorts = {
  channelStoreFor(tx: Tx): ChannelStore;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  jobResource(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
  jobOpen(ctx: WorkspaceContext, jobId: string): Promise<void>;
  /** The workspace's time zone: the daily cap's day. */
  timeZone(ctx: WorkspaceContext): Promise<string>;
  /** A stored file's scan status and hash, read as the system; null when there is none. */
  fileState(tx: Tx, workspaceId: string, fileId: string): Promise<{ status: string; sha256: string | null } | null>;
  /** The files module's `storeUpload` as a `cv`, for the arrival's job; absent where the app only settles (the worker). */
  storeFile?(
    ctx: WorkspaceContext,
    file: { fileName: string; contentType: string; data: Buffer },
    jobId: string,
  ): Promise<string>;
  /**
   * Deletes a stored file no application holds; absent in the worker. `jobId` is the arrival's job, which a recruiter
   * in a group names to discard (ADR-029 point 11).
   */
  discardFile?(ctx: WorkspaceContext, fileId: string, jobId: string): Promise<void>;
  file(
    ctx: WorkspaceContext,
    arrival: { jobId: string; source: Source; fileId: string; sha256: string },
    confirmation: Pick<ImportBatch, 'confirmedBy' | 'confirmedAt' | 'wordingKey' | 'wordingVersion'>,
  ): Promise<{ applicationId: string; personId: string; sourceId: string }>;
  auditSwitch(ctx: WorkspaceContext, row: ChannelSwitch): Promise<void>;
  /** By Credalent itself: nobody was at the screen. */
  auditFiled(
    ctx: WorkspaceContext,
    filed: { arrival: Arrival; applicationId: string; personId: string },
  ): Promise<void>;
  auditDismissed(ctx: WorkspaceContext, arrival: Arrival): Promise<void>;
  auditWaitingAdded(ctx: WorkspaceContext, jobId: string, count: number): Promise<void>;
  newId(): string;
  now(): Date;
};

const setChannelSchema = z.discriminatedUnion('enabled', [
  z.strictObject({
    jobId: z.uuid(),
    channel: z.enum(CHANNELS),
    enabled: z.literal(true),
    // SAFETY: mutation check: made this z.boolean() -> channel-arrivals.test.ts "without the confirmation" failed
    rightToProcessConfirmed: z.literal(true),
    wordingKey: z.literal(CHANNEL_WORDING_KEY),
  }),
  z.strictObject({ jobId: z.uuid(), channel: z.enum(CHANNELS), enabled: z.literal(false) }),
]);
export type SetChannelInput = z.input<typeof setChannelSchema>;

const arrivalSchema = z.strictObject({
  jobId: z.uuid(),
  channel: z.enum(CHANNELS),
  externalId: z.string().min(1).max(600),
  fileName: z.string().min(1).max(255),
  data: z.instanceof(Uint8Array),
});
export type ChannelArrivalInput = z.input<typeof arrivalSchema>;
export type ChannelArrivalResult = { arrivalId: string; status: ArrivalStatus; reason: ReviewReason | null };

const itemsSchema = z.strictObject({ jobId: z.uuid(), arrivalIds: z.array(z.uuid()).min(1).max(MAX_ADD_WAITING) });

export type ReviewItem = {
  arrivalId: string;
  channel: Channel;
  receivedAt: Date;
  /** `scan_pending`: accepted, and still waiting for its security scan long after it should have finished. */
  reason: ReviewReason | 'scan_pending';
  fileName: string | null;
  fileType: string;
  sizeBytes: number;
  /** Its file is stored and clean, so a person may add it. */
  addable: boolean;
  /** It could be added but its channel is off: turning it on again allows it. */
  blockedByOff: boolean;
};
export type JobChannels = {
  /** The channels turned on for the job. */
  on: Channel[];
  /** Today's automatic arrivals reached the cap. */
  capReached: boolean;
};

const resultOf = ({ id, status, reason }: Arrival): ChannelArrivalResult => ({ arrivalId: id, status, reason });

export function channelUseCases(ports: ChannelPorts) {
  const { channelStoreFor, authorize, jobResource, jobOpen, fileState, newId, now } = ports;

  /**
   * Every command: admins and recruiters (`candidate.create`), on a job of this workspace, which a recruiter in a group
   * must work on (ADR-029 point 11).
   */
  // SAFETY: mutation check: removed the job check -> channel-arrivals.test.ts "another workspace's job" failed
  const onJob = addingTo(ports);

  /**
   * The two reads: the same people, by a `reads` action (`file.download`, the files' own audience), so the page still
   * shows while the workspace is paused.
   */
  async function readingJob(ctx: WorkspaceContext, jobId: string) {
    // The role first, so anyone else is refused (403), not told the job is missing. Admins and recruiters see every job.
    // SAFETY: mutation check: authorised `candidate.create` here -> channel-arrivals.test.ts "paused" failed
    await authorize(ctx, 'file.download', JOBS_IN_REACH);
    if (!(await jobResource(ctx, jobId))) throw new IntakeError('job_not_found');
  }

  async function stillOpen(ctx: WorkspaceContext, jobId: string) {
    try {
      await jobOpen(ctx, jobId);
    } catch (error) {
      if (error instanceof JobClosedError) throw new IntakeError('job_closed');
      throw error;
    }
  }

  const switchOf = async (ctx: WorkspaceContext, jobId: string, channel: Channel) =>
    (await channelStoreFor(ctx.tx).switches(ctx.workspaceId, jobId)).find((s) => s.channel === channel) ?? null;

  /** Files the clean file; the arrival then holds no file name. Returns what the caller audits last. */
  async function fileArrival(ctx: WorkspaceContext, arrival: Arrival, confirmation: ChannelSwitch) {
    const { fileId } = arrival;
    if (!fileId) throw new Error('an arrival to file has no stored file');
    const filed = await ports.file(
      ctx,
      { jobId: arrival.jobId, source: CHANNEL_SOURCE[arrival.channel], fileId, sha256: arrival.sha256 },
      confirmation,
    );
    const change = { status: 'filed', reason: null, fileName: null, sourceId: filed.sourceId } as const;
    await channelStoreFor(ctx.tx).updateArrival(ctx.workspaceId, arrival.id, change);
    return { arrival: { ...arrival, ...change }, ...filed };
  }

  async function review(ctx: WorkspaceContext, arrival: Arrival, reason: ReviewReason): Promise<Arrival> {
    await channelStoreFor(ctx.tx).updateArrival(ctx.workspaceId, arrival.id, { status: 'review', reason });
    return { ...arrival, status: 'review', reason };
  }

  const overdueSince = () => new Date(now().getTime() - SCAN_OVERDUE_MS);

  /** A listed CV whose stored file is clean, so a person could add it. */
  const storedToAdd = async (ctx: WorkspaceContext, a: Arrival) =>
    a.status === 'review' &&
    a.reason !== null &&
    ADDABLE_REASONS.includes(a.reason) &&
    a.fileId !== null &&
    // SAFETY: only a clean file is ever filed. mutation check: dropped this -> channel-arrivals.test.ts "scan" failed
    (await fileState(ctx.tx, ctx.workspaceId, a.fileId))?.status === 'clean';

  return {
    /** Which channels are on for the job, and whether today's cap is reached. Admins and recruiters. */
    async jobChannels(ctx: WorkspaceContext, jobId: string): Promise<JobChannels> {
      await readingJob(ctx, jobId);
      const store = channelStoreFor(ctx.tx);
      const since = dayStart(now(), await ports.timeZone(ctx));
      return {
        on: (await store.switches(ctx.workspaceId, jobId)).filter((s) => s.enabled).map((s) => s.channel),
        capReached: (await store.countAcceptedSince(ctx.workspaceId, jobId, since)) >= CHANNEL_DAILY_CAP,
      };
    },

    /**
     * Turns a channel on, with the recruiter's one standing confirmation (owner, 23 Dec 2026), or off. Audited last.
     * Turning it to what it already is writes nothing.
     */
    async setChannel(ctx: WorkspaceContext, raw: SetChannelInput): Promise<void> {
      const input = setChannelSchema.parse(raw);
      await onJob(ctx, input.jobId);
      const store = channelStoreFor(ctx.tx);
      await store.lockJob(ctx.workspaceId, input.jobId);
      const current = await switchOf(ctx, input.jobId, input.channel);
      if ((current?.enabled ?? false) === input.enabled) return;
      let row: ChannelSwitch;
      if (input.enabled) {
        await stillOpen(ctx, input.jobId);
        const version = wordingVersion(input.wordingKey);
        if (!version) throw new IntakeError('invalid_wording');
        row = {
          workspaceId: ctx.workspaceId,
          jobId: input.jobId,
          channel: input.channel,
          enabled: true,
          confirmedBy: ctx.userId,
          confirmedAt: now(),
          wordingKey: input.wordingKey,
          wordingVersion: version,
        };
      } else {
        // Present and on, or the two states would have matched.
        row = { ...(current as ChannelSwitch), enabled: false };
      }
      await store.saveSwitch(row);
      await ports.auditSwitch(ctx, row);
    },

    /**
     * The one way an arrival is taken, whatever the channel. Refused (`IntakeError`) while the channel is off or the job
     * closed. The same channel and external id is taken once; a different file under it is refused. What cannot be read
     * as a CV, or is over the daily cap, goes to Needs review; a caller of the API hears it instead and nothing is written
     * (throwing rolls the transaction back). A file still being scanned is `waiting` until `settleChannelFile`.
     * Nothing is assessed, advanced or contacted.
     */
    async receiveChannelArrival(ctx: WorkspaceContext, raw: ChannelArrivalInput): Promise<ChannelArrivalResult> {
      const input = arrivalSchema.parse(raw);
      const { jobId, channel, externalId, fileName } = input;
      const data = Buffer.from(input.data);
      await onJob(ctx, jobId);
      const store = channelStoreFor(ctx.tx);
      await store.lockJob(ctx.workspaceId, jobId);
      const sha256 = createHash('sha256').update(data).digest('hex');
      const prior = await store.findArrival(ctx.workspaceId, channel, externalId);
      if (prior) {
        // What was here was erased with its person: it is never taken again, whatever it now holds.
        // SAFETY: mutation check: dropped this return -> outlook-import.test.ts "is not filed again" failed
        if (prior.sha256 === ERASED_SHA256) return resultOf(prior);
        // SAFETY: mutation check: dropped this refusal -> channel-arrivals.test.ts "under a batch" failed; dropped the
        // whole `prior` lookup -> "two concurrent sends" failed
        if (prior.sha256 !== sha256 || prior.jobId !== jobId) throw new IntakeError('idempotency_conflict');
        return resultOf(prior);
      }
      const standing = await switchOf(ctx, jobId, channel);
      // SAFETY: mutation check: dropped `!standing.enabled` -> channel-arrivals.test.ts "turned the channel off" failed
      if (!standing?.enabled) throw new IntakeError('channel_off');
      await stillOpen(ctx, jobId);

      /** The API's caller can act on a refusal; a mailbox or a folder cannot, so a person sees it listed. */
      const answersSender = channel === 'api';
      const receivedAt = now();
      const dot = fileName.lastIndexOf('.');
      const arrival: Arrival = {
        id: newId(),
        workspaceId: ctx.workspaceId,
        jobId,
        channel,
        externalId,
        status: 'waiting',
        reason: null,
        fileId: null,
        sha256,
        fileName,
        // The extension only, and never a whole dotless name.
        fileType: dot < 0 ? '' : fileName.slice(dot + 1, dot + 11).toLowerCase(),
        sizeBytes: data.length,
        receivedAt,
        acceptedAt: null,
        sourceId: null,
      };
      const readable = classifyAttachment(fileName, data, channel);
      // SAFETY: mutation check: stored every attachment unclassified -> channel-arrivals.test.ts "unusable" failed
      if (typeof readable === 'string') {
        if (answersSender) throw new IntakeError(readable);
        const listed = { ...arrival, status: 'review', reason: readable } as const;
        await store.insertArrival(listed);
        return resultOf(listed);
      }
      const since = dayStart(receivedAt, await ports.timeZone(ctx));
      // SAFETY: mutation check: dropped this count, and separately the lockJob above -> "Concurrent arrivals" failed
      const overCap = (await store.countAcceptedSince(ctx.workspaceId, jobId, since)) >= CHANNEL_DAILY_CAP;
      if (overCap && answersSender) throw new IntakeError('daily_limit');
      if (!ports.storeFile) throw new Error('storing arrivals is not wired in this app');
      const fileId = await ports.storeFile(ctx, { fileName, contentType: readable.contentType, data }, jobId);
      const state = (await fileState(ctx.tx, ctx.workspaceId, fileId))?.status;
      const rejected = state !== 'clean' && state !== 'pending';
      if (rejected && answersSender) throw new IntakeError('file_rejected');
      const stored: Arrival = {
        ...arrival,
        fileId,
        ...(rejected
          ? { status: 'review', reason: 'file_rejected' }
          : overCap
            ? { status: 'review', reason: 'daily_limit' }
            : { acceptedAt: receivedAt }),
      };
      await store.insertArrival(stored);
      // SAFETY: mutation check: filed a pending file -> channel-arrivals.test.ts "waits for the scan" failed
      if (stored.status !== 'waiting' || state !== 'clean') return resultOf(stored);
      const filed = await fileArrival(ctx, stored, standing);
      // The last statement before commit (AGENTS.md 3.6).
      await ports.auditFiled(ctx, filed);
      return resultOf(filed.arrival);
    },

    /**
     * The scan of a stored file settled: each arrival waiting for it is filed, or listed when the file was refused, or
     * the channel was turned off, the job closed or the workspace paused since it arrived. Run by the worker.
     */
    async settleChannelFile(ctx: WorkspaceContext, fileId: string): Promise<void> {
      const store = channelStoreFor(ctx.tx);
      const found = await store.arrivalsOfFile(ctx.workspaceId, fileId);
      const filed = [];
      for (const { id, jobId } of found) {
        await store.lockJob(ctx.workspaceId, jobId);
        // Read again under the lock: a person may have added or dismissed it meanwhile.
        const arrival = await store.getArrival(ctx.workspaceId, id);
        if (!arrival || (arrival.status !== 'waiting' && arrival.status !== 'review')) continue;
        const state = (await fileState(ctx.tx, ctx.workspaceId, fileId))?.status;
        if (state === 'pending') continue;
        if (state !== 'clean') {
          await review(ctx, arrival, 'file_rejected');
          continue;
        }
        if (arrival.status !== 'waiting') continue;
        const standing = await switchOf(ctx, jobId, arrival.channel);
        if (ctx.status !== 'active' || !standing?.enabled) {
          await review(ctx, arrival, 'not_filed');
          continue;
        }
        try {
          await stillOpen(ctx, jobId);
        } catch (error) {
          if (!(error instanceof IntakeError)) throw error;
          await review(ctx, arrival, 'not_filed');
          continue;
        }
        filed.push(await fileArrival(ctx, arrival, standing));
      }
      for (const entry of filed) await ports.auditFiled(ctx, entry);
    },

    /** The job's Needs review list, newest first. Admins and recruiters. */
    async listNeedsReview(ctx: WorkspaceContext, jobId: string): Promise<ReviewItem[]> {
      await readingJob(ctx, jobId);
      const items: ReviewItem[] = [];
      const switches = await channelStoreFor(ctx.tx).switches(ctx.workspaceId, jobId);
      // shortcut: a waiting row whose file is already clean (its FileClean.v1 lost) reads "still waiting for its scan"
      // too, and only Dismiss acts on it; re-settle overdue rows in a sweep if the queue ever dead-letters one.
      for (const a of await channelStoreFor(ctx.tx).listReview(ctx.workspaceId, jobId, overdueSince())) {
        const { id: arrivalId, channel, receivedAt, fileName, fileType, sizeBytes } = a;
        const reason = a.status === 'waiting' ? 'scan_pending' : (a.reason ?? 'not_filed');
        const stored = await storedToAdd(ctx, a);
        const on = switches.some((s) => s.channel === channel && s.enabled);
        items.push({
          arrivalId,
          channel,
          receivedAt,
          reason,
          fileName,
          fileType,
          sizeBytes,
          addable: stored && on,
          blockedByOff: stored && !on,
        });
      }
      return items;
    },

    /** Off the list: the file name is cleared and a stored file deleted. Nobody is told. Audited last. */
    async dismissArrival(ctx: WorkspaceContext, input: { jobId: string; arrivalId: string }): Promise<void> {
      const { jobId, arrivalIds } = itemsSchema.parse({ jobId: input.jobId, arrivalIds: [input.arrivalId] });
      await onJob(ctx, jobId);
      const store = channelStoreFor(ctx.tx);
      await store.lockJob(ctx.workspaceId, jobId);
      const arrival = await store.getArrival(ctx.workspaceId, arrivalIds[0] as string);
      const listed =
        arrival?.status === 'review' || (arrival?.status === 'waiting' && arrival.receivedAt < overdueSince());
      if (arrival?.jobId !== jobId || !listed) throw new IntakeError('arrival_not_found');
      await store.updateArrival(ctx.workspaceId, arrival.id, { status: 'dismissed', fileName: null });
      if (arrival.fileId) {
        if (!ports.discardFile) throw new Error('discarding arrivals is not wired in this app');
        await ports.discardFile(ctx, arrival.fileId, jobId);
      }
      await ports.auditDismissed(ctx, arrival);
    },

    /**
     * A person adds waiting CVs they were shown a preview of (AIV-P2-170), under the channel's standing confirmation; not
     * counted against the cap. One no longer waiting, or with no clean file, is skipped. Returns how many were added.
     */
    async addWaiting(
      ctx: WorkspaceContext,
      input: { jobId: string; arrivalIds: string[] },
    ): Promise<{ added: number }> {
      const { jobId, arrivalIds } = itemsSchema.parse(input);
      await onJob(ctx, jobId);
      await stillOpen(ctx, jobId);
      const store = channelStoreFor(ctx.tx);
      await store.lockJob(ctx.workspaceId, jobId);
      let added = 0;
      for (const id of new Set(arrivalIds)) {
        const arrival = await store.getArrival(ctx.workspaceId, id);
        if (arrival?.jobId !== jobId || !(await storedToAdd(ctx, arrival))) continue;
        const standing = await switchOf(ctx, jobId, arrival.channel);
        // Nothing is filed under a confirmation whose channel was turned off.
        // SAFETY: mutation check: dropped `!standing.enabled` -> channel-arrivals.test.ts "turned off while" failed
        if (!standing?.enabled) continue;
        await fileArrival(ctx, arrival, standing);
        added++;
      }
      if (added > 0) await ports.auditWaitingAdded(ctx, jobId, added);
      return { added };
    },
  };
}

export type ChannelUseCases = ReturnType<typeof channelUseCases>;
