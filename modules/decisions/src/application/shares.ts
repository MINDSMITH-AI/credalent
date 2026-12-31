import type { Tx } from '@credalent/db';
import { auditReasonSchema } from '@credalent/audit';
import { assertJobOpen } from '@credalent/jobs';
import type { WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { coversMembers, PackError, type DecisionPack, type PackStatus } from '../domain/pack.ts';
import {
  carriesRawFileOrContact,
  CLIENT_CHOICES,
  CLIENT_NAME_MAX,
  FEEDBACK_MAX,
  JOIN_TIMES_MAX,
  hasDuplicateEmail,
  RECIPIENTS_MAX,
  reminderDue,
  undoable,
  type ClientResponse,
  shareExpiry,
  shareState,
  type ClientView,
  type PackShare,
  type ShareState,
} from '../domain/share.ts';
import type { Ports as PackPorts } from './packs.ts';
import { recruits } from '@credalent/workspaces';

/** The share store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type ShareStore = {
  insert(share: PackShare): Promise<void>;
  /** With `lock`, holds the row until commit. */
  find(workspaceId: string, shareId: string, lock?: boolean): Promise<PackShare | null>;
  /** Newest first. */
  listForPack(workspaceId: string, packId: string): Promise<PackShare[]>;
  revoke(workspaceId: string, shareId: string, by: string, at: Date): Promise<void>;
  /** Replaces a live link's token hash only while it is still `from` (compare-and-set); false when it changed or ended. */
  replaceToken(workspaceId: string, shareId: string, from: string, to: string): Promise<boolean>;
  markOpened(workspaceId: string, shareId: string, at: Date): Promise<void>;
  /** Sets `responded_at` (AIV-P2-014). */
  markResponded(workspaceId: string, shareId: string, at: Date): Promise<void>;
  insertResponses(workspaceId: string, shareId: string, responses: ClientResponse[]): Promise<void>;
  /** In no particular order. */
  listResponses(workspaceId: string, shareId: string): Promise<ClientResponse[]>;
  /** The links `userId` made, newest first, each with its pack's job (AIV-P2-015). */
  listSharedBy(workspaceId: string, userId: string): Promise<(PackShare & { jobId: string })[]>;
  /** The links asked to remind once and not expired at `at`, oldest first, locked until commit (AIV-P1-268). */
  listRemindable(workspaceId: string, at: Date): Promise<PackShare[]>;
  markReminded(workspaceId: string, shareId: string, at: Date): Promise<void>;
};

export type SharePorts = Pick<PackPorts, 'storeFor' | 'authorize' | 'job' | 'jobsFor' | 'newId' | 'now'> & {
  shareStoreFor(tx: Tx): ShareStore;
  /** The workspace's `clientShareLinkDays` setting (AIV-P1-051), read now: a change applies to links made after it. */
  shareDays(ctx: WorkspaceContext): Promise<number>;
  /** A fresh random token and its SHA-256 hash. */
  newToken(): { token: string; hash: string };
  /** `pack.shared` (the pack; the client's name as the note), last. */
  /** The person's reason is the note (AIV-P1-517); the client's name is a value. */
  auditShared(ctx: WorkspaceContext, pack: DecisionPack, share: PackShare, reason: string): Promise<void>;
  /** The jobs contract's `holdOpen`: holds the job's row against a close and refuses a closed job (AIV-P1-517). */
  holdOpen(ctx: WorkspaceContext, jobId: string): Promise<void>;
  /** `pack.link_reissued` (the pack, with the share), last (AIV-P1-477). */
  auditReissued(ctx: WorkspaceContext, pack: DecisionPack, share: PackShare, reason: string): Promise<void>;
  /** `pack.share_revoked` (the pack), last. */
  auditRevoked(ctx: WorkspaceContext, pack: DecisionPack, share: PackShare): Promise<void>;
  /** `pack.share_undone` (the pack, with the share), last (AIV-P1-268). */
  auditUndone(ctx: WorkspaceContext, pack: DecisionPack, share: PackShare): Promise<void>;
  /** `pack.results_emailed` (the pack; the recipient's name as the note, never the address), last (AIV-P1-306). */
  auditResultsEmailed(
    ctx: WorkspaceContext,
    pack: DecisionPack,
    sent: { name: string; sendId: string; messageId: string },
  ): Promise<void>;
  /** `pack.exported` (the pack, with the format), last (AIV-P1-306). */
  auditExported(ctx: WorkspaceContext, pack: DecisionPack, format: 'text'): Promise<void>;
};

/** Validated in the use case, whatever the caller checked (AGENTS.md 3.7). */
export const shareInputSchema = z
  .strictObject({
    packId: z.uuid(),
    // 1 to 10 people, each with their own link and view (AIV-P1-218); one address once.
    recipients: z
      .array(
        z.strictObject({
          name: z.string().trim().min(1).max(CLIENT_NAME_MAX),
          email: z.email().max(254),
          // Who the client chooses for (AIV-P2-014), and whom the recruiter recommends (AIV-P1-471): only people in
          // the view. The rest is the web app's to draw.
          view: z
            .looseObject({
              members: z.array(z.looseObject({ candidateId: z.uuid() })).min(1),
              recommended: z.array(z.uuid()).max(50).optional(),
            })
            .refine(
              (view) => (view.recommended ?? []).every((id) => view.members.some((m) => m.candidateId === id)),
              'recommended_not_in_view',
            ),
        }),
      )
      .min(1)
      .max(RECIPIENTS_MAX)
      .refine((recipients) => !hasDuplicateEmail(recipients.map((r) => r.email)), 'duplicate_email'),
    // AIV-P1-268: the day to answer by (the caller offers only days ahead in the workspace's calendar), and whether to
    // remind each recipient once when it passes with no answer, which needs the day.
    answerBy: z.iso.date().optional(),
    remind: z.boolean().default(false),
    /** The person's reason, each link's audit note (AIV-P1-517); never an email address. */
    reason: auditReasonSchema,
  })
  .refine((input) => !input.remind || input.answerBy !== undefined, { path: ['remind'], message: 'no_answer_by' });
export type ShareInput = z.input<typeof shareInputSchema>;

/** Who a decided pack's results are emailed to (AIV-P1-306): 1 to 10 people, one address once, one `sendId` a preview. */
export const resultsInputSchema = z.strictObject({
  packId: z.uuid(),
  sendId: z.uuid(),
  recipients: z
    .array(
      z.strictObject({
        // SAFETY: the name is the audit note, so an address typed as the name is refused (AGENTS.md 1.2).
        name: z
          .string()
          .trim()
          .min(1)
          .max(CLIENT_NAME_MAX)
          .regex(/^[^@]*$/),
        email: z.email().max(254),
      }),
    )
    .min(1)
    .max(RECIPIENTS_MAX)
    .refine((recipients) => !hasDuplicateEmail(recipients.map((r) => r.email)), 'duplicate_email'),
});
export type ResultsInput = z.input<typeof resultsInputSchema>;

/** A share as the pack page lists it: never the token or the view. */
export type ShareSummary = Pick<
  PackShare,
  'id' | 'clientName' | 'clientEmail' | 'sharedAt' | 'expiresAt' | 'revokedAt' | 'lastOpenedAt' | 'respondedAt'
> & {
  state: ShareState;
  /** What the client chose through this link (AIV-P2-015), empty until they sent it. */
  responses: ClientResponse[];
  /** Who already had an interview when this link was made (AIV-P1-785): the client was asked to move them forward. */
  interviewed?: string[];
};

/** One of the member's own client links across the workspace, for My desk (AIV-P2-015). */
export type MyClientLink = Pick<PackShare, 'id' | 'packId' | 'clientName' | 'sharedAt' | 'respondedAt'> & {
  jobId: string;
  state: ShareState;
};

/** Runs per link before the audit writes in the share's transaction: the caller queues that recipient's email there. */
export type Alongside = (
  share: { id: string; clientEmail: string; sharedAt: Date; expiresAt: Date },
  token: string,
) => Promise<void>;

/** The stored view's members marked interviewed; none on links shared before the mark. */
const interviewedIn = (view: ClientView): string[] =>
  z
    .array(
      z
        .object({ candidateId: z.string(), interviewed: z.literal(true) })
        .nullable()
        .catch(null),
    )
    .catch([])
    .parse(view['members'])
    .flatMap((m) => m?.candidateId ?? []);

export function shareUseCases(ports: SharePorts) {
  const { storeFor, shareStoreFor, authorize, now } = ports;

  /** The pack, locked until commit, when the context sees its job and may prepare packs on it (`pack.prepare`). */
  async function preparing(ctx: WorkspaceContext, packId: string, lock = true, sending = false) {
    const valid = z.uuid().safeParse(packId).success;
    // SAFETY: one lock order with a close (AIV-P1-517): job, then share, then pack. A send reads the pack unlocked,
    // holds the job, and only then locks the pack, so it never holds the pack while waiting on a closing job.
    const pack = valid ? await storeFor(ctx.tx).findPack(ctx.workspaceId, packId, lock && !sending) : null;
    const job = pack && (await ports.job(ctx, pack.jobId));
    if (!pack || !job) throw new PackError('pack_not_found');
    await authorize(ctx, 'pack.prepare', job);
    if (!sending) return pack;
    // A closed job sends nothing new (AIV-P1-478), and a close cannot slip in before this commits (AIV-P1-517);
    // revoking or undoing a link still works.
    assertJobOpen(job);
    await ports.holdOpen(ctx, job.jobId);
    if (!lock) return pack;
    const locked = await storeFor(ctx.tx).findPack(ctx.workspaceId, packId, true);
    if (!locked) throw new PackError('pack_not_found');
    return locked;
  }

  /** `preparing`, for what may leave with the decisions (AIV-P1-306): a decided pack, with no raw file or contact detail. */
  async function releasing(ctx: WorkspaceContext, packId: string, content: object, lock: boolean) {
    const pack = await preparing(ctx, packId, lock);
    // SAFETY: results go out only once a person recorded every decision (AGENTS.md 1.5).
    if (pack.status !== 'decided') throw new PackError('pack_not_ready');
    // SAFETY: an email cannot be taken back, so a file link or a contact detail refuses the whole send (AGENTS.md 1.9).
    if (carriesRawFileOrContact(content)) throw new PackError('raw_data_in_view');
    return pack;
  }

  return {
    /** One link per recipient in the caller's one transaction: all of them, or none (AIV-P1-218). */
    async sharePack(
      ctx: WorkspaceContext,
      raw: ShareInput,
      alongside?: Alongside,
    ): Promise<{ links: { shareId: string; clientName: string; token: string; expiresAt: Date }[] }> {
      const input = shareInputSchema.parse(raw);
      const pack = await preparing(ctx, input.packId, true, true);
      // SAFETY: a view with a file link or a contact detail is never shared (AGENTS.md 1.9).
      if (input.recipients.some((r) => carriesRawFileOrContact(r.view))) throw new PackError('raw_data_in_view');
      const sharedAt = now();
      const expiresAt = shareExpiry(sharedAt, await ports.shareDays(ctx));
      const made: { share: PackShare; token: string }[] = [];
      for (const r of input.recipients) {
        const { token, hash } = ports.newToken();
        const share: PackShare = {
          id: ports.newId(),
          workspaceId: ctx.workspaceId,
          packId: pack.id,
          tokenHash: hash,
          clientName: r.name,
          clientEmail: r.email,
          view: r.view,
          sharedBy: ctx.userId,
          sharedAt,
          expiresAt,
          revokedAt: null,
          revokedBy: null,
          lastOpenedAt: null,
          respondedAt: null,
          answerBy: input.answerBy ?? null,
          remind: input.remind,
          reminderSentAt: null,
        };
        await shareStoreFor(ctx.tx).insert(share);
        await alongside?.(share, token);
        made.push({ share, token });
      }
      // The audit entries are the transaction's last writes (AGENTS.md 3.6).
      for (const { share } of made) await ports.auditShared(ctx, pack, share, input.reason);
      return {
        links: made.map(({ share, token }) => ({ shareId: share.id, clientName: share.clientName, token, expiresAt })),
      };
    },

    async listShares(ctx: WorkspaceContext, packId: string): Promise<ShareSummary[]> {
      const pack = await preparing(ctx, packId, false);
      const at = now();
      const store = shareStoreFor(ctx.tx);
      const summaries: ShareSummary[] = [];
      for (const s of await store.listForPack(ctx.workspaceId, pack.id))
        summaries.push({
          id: s.id,
          clientName: s.clientName,
          clientEmail: s.clientEmail,
          sharedAt: s.sharedAt,
          expiresAt: s.expiresAt,
          revokedAt: s.revokedAt,
          lastOpenedAt: s.lastOpenedAt,
          respondedAt: s.respondedAt,
          state: shareState(s, at),
          responses: s.respondedAt ? await store.listResponses(ctx.workspaceId, s.id) : [],
          interviewed: interviewedIn(s.view),
        });
      return summaries;
    },

    /**
     * The member's own client links on jobs they can see (AIV-P2-015), newest first: My desk's "Client decisions
     * received" and what still waits on a client. Admins and recruiters (`pack.prepare`); nobody else shares, so others
     * get an empty list.
     */
    async listMyClientLinks(ctx: WorkspaceContext): Promise<MyClientLink[]> {
      if (!recruits(ctx.role)) return [];
      const at = now();
      const links: MyClientLink[] = [];
      const shared = await shareStoreFor(ctx.tx).listSharedBy(ctx.workspaceId, ctx.userId);
      const visible = await ports.jobsFor(ctx, 'job.view', [...new Set(shared.map((s) => s.jobId))]);
      for (const s of shared) {
        // A link on a job the member can no longer see stays off their desk.
        if (!visible.has(s.jobId)) continue;
        const { id, packId, clientName, sharedAt, respondedAt, jobId } = s;
        links.push({ id, packId, clientName, sharedAt, respondedAt, jobId, state: shareState(s, at) });
      }
      return links;
    },

    /**
     * "Issue a new link" (AIV-P1-477): a live link gets a new token, returned once; the old one opens nothing. Only its
     * hash is stored. Access as `sharePack`, refused on a closed job; audited `pack.link_reissued` last. Throws
     * `share_not_found`, and `share_ended` for a revoked or expired link or a racing second reissue.
     */
    async reissueShareLink(
      ctx: WorkspaceContext,
      shareId: string,
      rawReason: string,
    ): Promise<{ token: string; expiresAt: Date }> {
      const reason = auditReasonSchema.parse(rawReason);
      const store = shareStoreFor(ctx.tx);
      // Read without a lock, so of two racing reissues the compare-and-set below lets only one through.
      const share = z.uuid().safeParse(shareId).success ? await store.find(ctx.workspaceId, shareId) : null;
      if (!share) throw new PackError('share_not_found');
      const pack = await preparing(ctx, share.packId, true, true);
      if (shareState(share, now()) !== 'active') throw new PackError('share_ended');
      const { token, hash } = ports.newToken();
      // SAFETY: compare-and-set on the old hash: of two racing reissues only one replaces it.
      if (!(await store.replaceToken(ctx.workspaceId, share.id, share.tokenHash, hash)))
        throw new PackError('share_ended');
      await ports.auditReissued(ctx, pack, { ...share, tokenHash: hash }, reason);
      return { token, expiresAt: share.expiresAt };
    },

    /** Ends the link at once; revoking a revoked link changes and audits nothing. */
    async revokeShare(ctx: WorkspaceContext, shareId: string): Promise<void> {
      const store = shareStoreFor(ctx.tx);
      const share = z.uuid().safeParse(shareId).success ? await store.find(ctx.workspaceId, shareId, true) : null;
      if (!share) throw new PackError('share_not_found');
      const pack = await preparing(ctx, share.packId);
      if (share.revokedAt) return;
      const at = now();
      await store.revoke(ctx.workspaceId, share.id, ctx.userId, at);
      await ports.auditRevoked(ctx, pack, { ...share, revokedAt: at, revokedBy: ctx.userId });
    },

    /**
     * "Undo send" (AIV-P1-268): within `UNDO_MS` of a send, revokes every link of it on the pack and, through `cancel`,
     * takes back its emails not sent yet, then audits `pack.share_undone` per link, last. All or nothing: past the
     * window, or when an email already left (`cancel` false), throws `undo_expired` and the caller's transaction rolls
     * back. Access as `revokeShare`.
     */
    async undoSend(
      ctx: WorkspaceContext,
      packId: string,
      cancel?: (shareId: string) => Promise<boolean>,
    ): Promise<{ undone: number }> {
      const pack = await preparing(ctx, packId);
      const at = now();
      const store = shareStoreFor(ctx.tx);
      const shares = (await store.listForPack(ctx.workspaceId, pack.id)).filter((s) => undoable(s, at));
      if (shares.length === 0) throw new PackError('undo_expired');
      for (const share of shares) {
        await store.revoke(ctx.workspaceId, share.id, ctx.userId, at);
        // SAFETY: an email that already left cannot be taken back, so neither is the send.
        if (cancel && !(await cancel(share.id))) throw new PackError('undo_expired');
      }
      for (const share of shares)
        await ports.auditUndone(ctx, pack, { ...share, revokedAt: at, revokedBy: ctx.userId });
      return { undone: shares.length };
    },

    async checkResults(ctx: WorkspaceContext, packId: string, content: object): Promise<void> {
      await releasing(ctx, packId, content, false);
    },

    async emailResults(
      ctx: WorkspaceContext,
      raw: ResultsInput,
      content: object,
      queue: (recipient: { name: string; email: string }) => Promise<{ messageId: string } | null>,
    ): Promise<{ queued: number }> {
      const { packId, sendId, recipients } = resultsInputSchema.parse(raw);
      // Locked: a second confirm of the same send waits here, then finds each email queued.
      const pack = await releasing(ctx, packId, content, true);
      const sent: { name: string; sendId: string; messageId: string }[] = [];
      for (const r of recipients) {
        const queued = await queue(r);
        if (queued) sent.push({ name: r.name, sendId, messageId: queued.messageId });
      }
      // The audit entries are the transaction's last writes (AGENTS.md 3.6).
      for (const s of sent) await ports.auditResultsEmailed(ctx, pack, s);
      return { queued: sent.length };
    },

    async exportResults(ctx: WorkspaceContext, packId: string, content: object): Promise<void> {
      await ports.auditExported(ctx, await releasing(ctx, packId, content, true), 'text');
    },
  };
}

export type ReminderPorts = {
  shareStoreFor(tx: Tx): ShareStore;
  /** Queues the link's sealed reminder to its client; false, queuing nothing, when its email never went (OUTBOUND off). */
  queueReminder(tx: Tx, workspaceId: string, shareId: string): Promise<boolean>;
  /** Whether the shortlist still waits on its client: not once everyone in it has a recorded decision. */
  waits(tx: Tx, workspaceId: string, shareId: string): Promise<boolean>;
  /** `pack.share_reminded` as the system (the pack, its job and the share), last. */
  auditReminded(tx: Tx, share: PackShare): Promise<void>;
  /** The workspace's time zone: the answer-by day ends at its midnight. */
  timeZone(tx: Tx, workspaceId: string): Promise<string>;
  now(): Date;
};

/**
 * The worker's reminder sweep for one workspace (AIV-P1-268), in its scoped transaction: each link `reminderDue` gets
 * its one reminder, is marked reminded and audited last. Idempotent: a second run finds them reminded. Returns how many.
 */
export async function remindDue(p: ReminderPorts, tx: Tx, workspaceId: string): Promise<number> {
  const at = p.now();
  const store = p.shareStoreFor(tx);
  const reminded: PackShare[] = [];
  const timeZone = await p.timeZone(tx, workspaceId);
  for (const share of await store.listRemindable(workspaceId, at)) {
    if (!reminderDue(share, at, timeZone)) continue;
    // SAFETY: a client is never chased for people who already have a decision (AIV-P1-788).
    if (!(await p.waits(tx, workspaceId, share.id))) continue;
    if (!(await p.queueReminder(tx, workspaceId, share.id))) continue;
    await store.markReminded(workspaceId, share.id, at);
    reminded.push(share);
  }
  // The audit entries are the transaction's last writes (AGENTS.md 3.6).
  for (const share of reminded) await p.auditReminded(tx, share);
  return reminded.length;
}

/** What the client's link opens: the view while the link is active, otherwise only why not (no candidate data). */
export type OpenedShare =
  | {
      status: 'open';
      shareId: string;
      clientName: string;
      view: ClientView;
      sharedAt: Date;
      expiresAt: Date;
      /** When the client sent their choices, and what they chose (AIV-P2-014); null and empty until then. */
      respondedAt: Date | null;
      responses: ClientResponse[];
      /** The pack's decisions are recorded: the recipient reviews and sends no choices (AIV-P1-218). */
      decided: boolean;
    }
  | { status: 'expired' | 'revoked' | 'unknown' };

/** What sending the client's choices did (AIV-P2-014); `incomplete` names who has no choice. */
export type RespondOutcome =
  | { status: 'sent'; respondedAt: Date }
  | { status: 'already_sent' }
  | { status: 'incomplete'; missing: string[] }
  | { status: 'invalid' | 'expired' | 'revoked' | 'unknown' | 'decided' };

export const responsesInput = z
  .array(
    z
      .strictObject({
        candidateId: z.uuid(),
        choice: z.enum(CLIENT_CHOICES),
        feedback: z
          .string()
          .trim()
          .max(FEEDBACK_MAX)
          .nullish()
          .transform((f) => f || null),
        // "I'll join the interview" and when (AIV-P1-282): optional, with Interview only.
        willJoin: z.boolean().default(false),
        times: z
          .array(
            z
              .strictObject({ start: z.iso.datetime(), end: z.iso.datetime() })
              .refine((t) => Date.parse(t.end) > Date.parse(t.start), { path: ['end'] }),
          )
          .max(JOIN_TIMES_MAX)
          .default([]),
      })
      // SAFETY: a Question is sent with what the client asks (AIV-P1-269).
      .refine((r) => r.choice !== 'question' || r.feedback !== null, { path: ['feedback'] })
      .refine((r) => r.choice === 'interview' || (!r.willJoin && r.times.length === 0), { path: ['willJoin'] }),
  )
  .max(50);

export type ClientSharePorts = {
  hash(token: string): string;
  /** The link with this hash, read across workspaces as aivera_public (its workspace and id only). */
  findToken(hash: string): Promise<{ workspaceId: string; id: string } | null>;
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  workspaceActive(tx: Tx, workspaceId: string): Promise<boolean>;
  shareStoreFor(tx: Tx): ShareStore;
  /** `pack.share_opened` as the client (`{ type: 'client', id: shareId }`), last. */
  auditOpened(tx: Tx, share: PackShare): Promise<void>;
  /** `pack.client_responded` as the client, with the share id and how many choices, last (AIV-P2-014). */
  auditResponded(tx: Tx, share: PackShare, count: number): Promise<void>;
  /** The pack's job and status, read in the link's workspace transaction. */
  packOf(tx: Tx, workspaceId: string, packId: string): Promise<{ jobId: string; status: PackStatus } | null>;
  now(): Date;
};

/**
 * Runs in the client's send before the audit write (AIV-P2-015): the web app queues the email to the recruiter who
 * shared the link there, so it is queued exactly once, with the send.
 */
export type RespondAlongside = (tx: Tx, share: PackShare & { jobId: string }) => Promise<void>;

/** 32 random bytes, base64url: 256 bits (AIV-P2-013 asks for at least 128). */
export const shareToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/**
 * The client page (AIV-P2-013). No session: the token is the only credential. Only its hash is looked up, and every read
 * and write after that runs in the link's workspace under row-level security.
 */
export function clientShareUseCases(p: ClientSharePorts) {
  /** The live share a token opens, in its workspace's transaction, or why it opens nothing. */
  async function scoped<T>(
    token: string,
    work: (tx: Tx, share: PackShare) => Promise<T>,
  ): Promise<{ status: 'open'; value: T } | { status: 'expired' | 'revoked' | 'unknown' }> {
    if (!shareToken.safeParse(token).success) return { status: 'unknown' };
    const found = await p.findToken(p.hash(token));
    if (!found) return { status: 'unknown' };
    return p.inWorkspace(found.workspaceId, async (tx) => {
      const share = await p.shareStoreFor(tx).find(found.workspaceId, found.id, true);
      if (!share) return { status: 'unknown' as const };
      // A suspended workspace takes no new work (AIV-P2-037): its links read as no longer active.
      const state = (await p.workspaceActive(tx, found.workspaceId)) ? shareState(share, p.now()) : 'revoked';
      // SAFETY: an expired or revoked link opens nothing.
      if (state !== 'active') return { status: state };
      return { status: 'open' as const, value: await work(tx, share) };
    });
  }

  return {
    /** The client's view of the pack; each open is recorded on the share and audited. */
    async openShare(token: string): Promise<OpenedShare> {
      const opened = await scoped(token, async (tx, share) => {
        const store = p.shareStoreFor(tx);
        await store.markOpened(share.workspaceId, share.id, p.now());
        const responses = share.respondedAt ? await store.listResponses(share.workspaceId, share.id) : [];
        const decided = (await p.packOf(tx, share.workspaceId, share.packId))?.status === 'decided';
        await p.auditOpened(tx, share);
        return { share, responses, decided };
      });
      if (opened.status !== 'open') return opened;
      const { share, responses, decided } = opened.value;
      const { id, clientName, view, sharedAt, expiresAt, respondedAt } = share;
      return { status: 'open', shareId: id, clientName, view, sharedAt, expiresAt, respondedAt, responses, decided };
    },

    /** A live link's workspace and stored view, with nothing recorded (AIV-P1-291); null for a dead link. */
    async peekShare(token: string): Promise<{ workspaceId: string; view: ClientView } | null> {
      const peeked = await scoped(token, async (_tx, share) => ({ workspaceId: share.workspaceId, view: share.view }));
      return peeked.status === 'open' ? peeked.value : null;
    },

    /**
     * The client's choices, once per link (AIV-P2-014): one per candidate in the shared view, with optional feedback.
     * Stored as the client's responses on the share, never as hiring decisions: nothing moves a stage or contacts a
     * candidate (AGENTS.md 1.5). The share's row lock makes a second send wait and then find it sent.
     */
    async respond(token: string, raw: unknown, alongside?: RespondAlongside): Promise<RespondOutcome> {
      const parsed = responsesInput.safeParse(raw);
      if (!parsed.success) return { status: 'invalid' };
      const responses = parsed.data;
      const done = await scoped(token, async (tx, share): Promise<RespondOutcome> => {
        if (share.respondedAt) return { status: 'already_sent' };
        const pack = await p.packOf(tx, share.workspaceId, share.packId);
        // SAFETY: once the decisions are recorded, the recipients review the pack and send no choices (AIV-P1-218).
        if (pack?.status === 'decided') return { status: 'decided' };
        const members = share.view.members.map((m) => m.candidateId);
        const chosen = responses.map((r) => r.candidateId);
        const missing = members.filter((id) => !chosen.includes(id));
        if (missing.length > 0) return { status: 'incomplete', missing };
        // SAFETY: a choice only for a candidate the client was shown, each once.
        if (!coversMembers(members, chosen)) return { status: 'invalid' };
        const at = p.now();
        const store = p.shareStoreFor(tx);
        await store.insertResponses(share.workspaceId, share.id, responses);
        await store.markResponded(share.workspaceId, share.id, at);
        if (pack) await alongside?.(tx, { ...share, jobId: pack.jobId });
        await p.auditResponded(tx, share, responses.length);
        return { status: 'sent', respondedAt: at };
      });
      return done.status === 'open' ? done.value : done;
    },
  };
}
