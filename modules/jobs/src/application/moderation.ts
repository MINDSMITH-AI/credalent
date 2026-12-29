import type { AuditContract, NewEntry } from '@credalent/audit';
import type { WorkspacesContract } from '@credalent/workspaces';
import type { Tx } from '@credalent/db';
import type { FlaggedListing, ListingAppeals, ListingModeration } from '../contracts/index.ts';
import { JobError, toPublicListing, type Job } from '../domain/job.ts';
import {
  appealDecisionSchema,
  appealSchema,
  appealUntil,
  assertAppealable,
  listingFlags,
  moderationDecisionSchema,
  sameFlags,
  shownFlagsSchema,
  type AppealableDecision,
  type AppealOutcome,
  type ListingFlag,
  type ModerationDecision,
} from '../domain/moderation.ts';
import type { PublicJob } from '../domain/public-job.ts';
import { autoList, resourceOf, unlist, type Ports } from './jobs.ts';

/** A stored "Ask for a fix" or "Remove", with its appeal and the appeal's outcome once there are any (AIV-P5-062). */
export type ListingDecision = {
  id: string;
  workspaceId: string;
  jobId: string;
  decision: AppealableDecision;
  reason: string;
  decidedBy: string;
  decidedAt: Date;
  hiddenBefore: boolean;
  appealedBy: string | null;
  appealedAt: Date | null;
  explanation: string | null;
  outcome: AppealOutcome | null;
  outcomeReason: string | null;
  outcomeBy: string | null;
  outcomeAt: Date | null;
};

/** Every write runs under the job row's lock, as each use case takes it first. */
export type ListingDecisionStore = {
  add(
    row: Pick<
      ListingDecision,
      'id' | 'workspaceId' | 'jobId' | 'decision' | 'reason' | 'decidedBy' | 'decidedAt' | 'hiddenBefore'
    >,
  ): Promise<void>;
  get(workspaceId: string, jobId: string, id: string): Promise<ListingDecision | null>;
  /** The job's newest decision. */
  latestId(workspaceId: string, jobId: string): Promise<string | null>;
  /** The workspace's appeals no person has decided, oldest first. */
  openAppeals(workspaceId: string): Promise<ListingDecision[]>;
  appeal(decision: ListingDecision, appeal: { by: string; at: Date; explanation: string }): Promise<void>;
  decide(
    decision: ListingDecision,
    outcome: { by: string; at: Date; outcome: AppealOutcome; reason: string },
  ): Promise<void>;
};

export type ModerationPorts = Pick<Ports, 'storeFor' | 'publishListingChange' | 'newId' | 'now'> & {
  decisionsFor(tx: Tx): ListingDecisionStore;
  /** The name of a job's client, which its listing must never show; null when it cannot be read. */
  clientName(tx: Tx, workspaceId: string, clientId: string): Promise<string | null>;
  /** The workspace's scoped transaction as the app role, with the job scope set to all for it (ADR-012 point 6). */
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** The published listings no person has decided as they read now; with `jobId`, that one. */
  undecided(
    tx: Tx,
    workspaceId: string,
    jobId?: string,
  ): Promise<{ jobId: string; ownerUserId: string; job: PublicJob }[]>;
  /** The same of every workspace in one public read, without job or owner, and the listings with an open appeal. */
  undecidedEverywhere(): Promise<
    { workspaceId: string; appealedAt: Date | null; undecided: boolean; job: PublicJob }[]
  >;
  setModeration(tx: Tx, workspaceId: string, jobId: string, decision: ModerationDecision): Promise<void>;
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>;
};

/**
 * The operator console's moderation of job listings (AIV-P5-026, #530). The rules only fill the queue: nothing here runs
 * without a person's decision, and only "Remove" changes what candidates see, by unpublishing (never deleting).
 */
export function listingModeration(p: ModerationPorts): ListingModeration {
  const flagged = (rows: Awaited<ReturnType<ModerationPorts['undecided']>>): FlaggedListing[] =>
    rows.flatMap(({ jobId, ownerUserId, job }) => {
      const flags = listingFlags(job);
      return flags.length ? [{ jobId, ownerUserId, title: job.title, postedAt: job.postedAt, flags }] : [];
    });

  /** What the rules find in the job as its listing would read now, published or not. */
  async function flagsNow(tx: Tx, workspaceId: string, job: Job): Promise<ListingFlag[]> {
    const store = p.storeFor(tx);
    const version = await store.approvedVersion(workspaceId, job.id);
    const listing = toPublicListing(job, version ? await store.competencies(workspaceId, version.id) : []);
    return listingFlags({ ...listing, descriptor: listing.descriptor ?? '' });
  }

  /**
   * Puts a removed listing back as an accepted appeal asks, by `autoList`'s own rules: never a closed job, one past its
   * closing day or one whose text names the client. Hidden again if the recruiter had hidden it. Null when it stays off,
   * else the entries to audit.
   */
  async function putBack(tx: Tx, job: Job, decision: ListingDecision, at: Date): Promise<NewEntry[] | null> {
    const { workspaceId, hiddenBefore } = decision;
    const store = p.storeFor(tx);
    const version = await store.approvedVersion(workspaceId, job.id);
    const clientName = job.clientId ? await p.clientName(tx, workspaceId, job.clientId) : null;
    // A client whose name cannot be read cannot be kept off the listing (AGENTS.md 1.9), so it stays off.
    if (!version || (job.clientId && !clientName)) return null;
    const entries: NewEntry[] = [];
    const listed = await autoList(
      p,
      { tx, workspaceId },
      // Never published, for autoList: it skips a hidden job that was listed before.
      { ...job, hiddenFromCandidates: hiddenBefore, publishedAt: null },
      version.id,
      { workspaceName: job.publicDescriptor ?? '', clientName, at, via: 'appeal' },
      async (entry) => void entries.push(entry),
    );
    if (listed !== 'listed') return null;
    await store.setHidden(workspaceId, job.id, hiddenBefore);
    return entries;
  }

  return {
    listFlagged: (workspaceId) => p.inWorkspace(workspaceId, async (tx) => flagged(await p.undecided(tx, workspaceId))),

    flaggedEverywhere: async () =>
      (await p.undecidedEverywhere()).flatMap(({ workspaceId, appealedAt, undecided, job }) => [
        ...(undecided && listingFlags(job).length ? [{ workspaceId, postedAt: job.postedAt }] : []),
        // Waiting since it was appealed, not since the job was posted.
        ...(appealedAt ? [{ workspaceId, postedAt: appealedAt }] : []),
      ]),

    listAppeals: (workspaceId) =>
      p.inWorkspace(workspaceId, async (tx) => {
        const appeals = [];
        for (const d of await p.decisionsFor(tx).openAppeals(workspaceId)) {
          const job = await p.storeFor(tx).getJob(workspaceId, d.jobId);
          if (!job || !d.appealedAt || !d.appealedBy || d.explanation === null) continue;
          appeals.push({
            decisionId: d.id,
            jobId: d.jobId,
            title: job.title,
            decision: d.decision,
            reason: d.reason,
            decidedBy: d.decidedBy,
            decidedAt: d.decidedAt,
            explanation: d.explanation,
            appealedBy: d.appealedBy,
            appealedAt: d.appealedAt,
            flags: await flagsNow(tx, workspaceId, job),
          });
        }
        return appeals;
      }),

    async decideAppeal({ operatorId, workspaceId, jobId, decisionId, onlyOperator, shown, ...input }, alongside) {
      const { outcome, reason } = appealDecisionSchema.parse(input);
      const seen = shownFlagsSchema.parse(shown);
      await p.inWorkspace(workspaceId, async (tx) => {
        const job = await p.storeFor(tx).getJob(workspaceId, jobId, { lock: true });
        const decisions = p.decisionsFor(tx);
        const decision = await decisions.get(workspaceId, jobId, decisionId);
        if (!job || !decision?.appealedAt || decision.outcome) throw new JobError('not_in_queue');
        if (decision.decidedBy === operatorId && !onlyOperator) throw new JobError('appeal_own');
        const at = p.now();
        let { published } = job;
        let entries: NewEntry[] = [];
        // A newer decision answered the listing as it read later, so an older appeal leaves the listing to it.
        if (outcome === 'accepted' && (await decisions.latestId(workspaceId, jobId)) === decisionId) {
          // An edit since the page opened must never be cleared unseen, as in `decideListing`.
          if (!sameFlags(await flagsNow(tx, workspaceId, job), seen)) throw new JobError('not_in_queue');
          // Published again since: the recruiter has already chosen whether it shows.
          const theirs = job.publishedAt !== null && job.publishedAt > decision.decidedAt;
          if (decision.decision === 'removed' && !published && !theirs) {
            const back = await putBack(tx, job, decision, at);
            if (back) {
              entries = back;
              published = true;
            }
          }
          if (published) await p.setModeration(tx, workspaceId, jobId, 'no_problem');
        }
        await decisions.decide(decision, { by: operatorId, at, outcome, reason });
        await alongside?.(tx, { published });
        for (const each of entries)
          await p.audit.record({ tx, workspaceId, actor: { type: 'operator', id: operatorId } }, each);
        const entry = {
          action: 'moderation.appeal_decided',
          subject: { type: 'job', id: jobId },
          note: reason,
          before: { published: job.published },
          after: { decision: outcome, published },
        } as const;
        await p.audit.recordPlatform({ actorId: operatorId, ...entry, after: { ...entry.after, workspaceId } }, tx);
        await p.audit.record({ tx, workspaceId, actor: { type: 'operator', id: operatorId } }, entry);
      });
    },

    async decideListing({ operatorId, workspaceId, jobId, shown, ...input }, alongside) {
      const decided = moderationDecisionSchema.parse(input);
      const seen = shownFlagsSchema.parse(shown);
      await p.inWorkspace(workspaceId, async (tx) => {
        // Locks the job row, as every listing write does, so a publish or edit runs before or after, never between.
        const job = await p.storeFor(tx).getJob(workspaceId, jobId, { lock: true });
        // A stale page or a second operator: the listing was unpublished, decided, or no longer reads as it was shown
        // (an edit that adds a fee must never be cleared by a "No problem" given to a photo request).
        const [now] = flagged(await p.undecided(tx, workspaceId, jobId));
        if (!job?.published || !now || !sameFlags(now.flags, seen)) throw new JobError('not_in_queue');
        if (decided.decision === 'removed') {
          await unlist(p, { tx, workspaceId }, job, p.now());
          // Hidden too, so the automatic listing never puts a removed job back (AIV-P1-668).
          await p.storeFor(tx).setHidden(workspaceId, jobId, true);
        }
        await p.setModeration(tx, workspaceId, jobId, decided.decision);
        const decisionId = p.newId();
        if (decided.decision !== 'no_problem')
          await p.decisionsFor(tx).add({
            id: decisionId,
            workspaceId,
            jobId,
            decision: decided.decision,
            reason: decided.reason,
            decidedBy: operatorId,
            decidedAt: p.now(),
            hiddenBefore: job.hiddenFromCandidates ?? false,
          });
        await alongside?.(tx, decisionId);
        const entry = {
          action: 'listing.moderated',
          subject: { type: 'job', id: jobId },
          ...(decided.decision !== 'no_problem' && { note: decided.reason }),
          before: { published: true },
          after: { decision: decided.decision, published: decided.decision !== 'removed' },
        } as const;
        // Both logs in the decision's transaction, the workspace's entry last (AGENTS.md 3.6, ADR-012 point 8).
        await p.audit.recordPlatform({ actorId: operatorId, ...entry, after: { ...entry.after, workspaceId } }, tx);
        await p.audit.record({ tx, workspaceId, actor: { type: 'operator', id: operatorId } }, entry);
      });
    },
  };
}

export type AppealPorts = Pick<Ports, 'storeFor' | 'now'> &
  Pick<ModerationPorts, 'decisionsFor'> & {
    authorize: WorkspacesContract['authorize'];
    audit: Pick<AuditContract, 'record' | 'recordPlatform'>;
  };

/**
 * The owner's side of moderation (AIV-P5-062): read a decision on their listing and appeal it once. `job.publish`, the
 * right to publish the listing the decision is about. An appeal changes nothing on the candidate site by itself.
 */
export function listingAppeals(p: AppealPorts): ListingAppeals {
  type Ctx = Parameters<ListingAppeals['get']>[0];
  async function decisionOf(ctx: Ctx, jobId: string, decisionId: string, lock = false) {
    const job = await p.storeFor(ctx.tx).getJob(ctx.workspaceId, jobId, { lock });
    if (!job) throw new JobError('not_found');
    await p.authorize(ctx, 'job.publish', resourceOf(job));
    const decision = await p.decisionsFor(ctx.tx).get(ctx.workspaceId, jobId, decisionId);
    if (!decision) throw new JobError('not_found');
    return decision;
  }

  return {
    async get(ctx, jobId, decisionId) {
      const d = await decisionOf(ctx, jobId, decisionId);
      const until = appealUntil(d.decidedAt);
      return {
        decision: d.decision,
        reason: d.reason,
        decidedAt: d.decidedAt,
        until,
        passed: p.now() > until,
        explanation: d.explanation,
        appealedAt: d.appealedAt,
        outcome: d.outcome,
        outcomeReason: d.outcomeReason,
      };
    },

    async appeal(ctx, { jobId, decisionId, ...input }) {
      const { explanation } = appealSchema.parse(input);
      const at = p.now();
      const decision = await decisionOf(ctx, jobId, decisionId, true);
      assertAppealable(decision, at);
      await p.decisionsFor(ctx.tx).appeal(decision, { by: ctx.userId, at, explanation });
      // Never the explanation: free text stays in its own row, which goes with the job, not in the append-only log.
      const entry = {
        action: 'moderation.appealed',
        subject: { type: 'job', id: jobId },
        after: { decision: decision.decision },
      } as const;
      await p.audit.recordPlatform(
        { actorId: ctx.userId, ...entry, after: { ...entry.after, workspaceId: ctx.workspaceId } },
        ctx.tx,
      );
      await p.audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        entry,
      );
    },
  };
}
