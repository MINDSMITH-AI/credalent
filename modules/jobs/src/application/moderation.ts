import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import type { FlaggedListing, ListingModeration } from '../contracts/index.ts';
import { JobError } from '../domain/job.ts';
import {
  listingFlags,
  moderationDecisionSchema,
  sameFlags,
  shownFlagsSchema,
  type ModerationDecision,
} from '../domain/moderation.ts';
import type { PublicJob } from '../domain/public-job.ts';
import { unlist, type Ports } from './jobs.ts';

export type ModerationPorts = Pick<Ports, 'storeFor' | 'publishListingChange' | 'now'> & {
  /** The workspace's scoped transaction as the app role, with the job scope set to all for it (ADR-012 point 6). */
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** The published listings no person has decided as they read now; with `jobId`, that one. */
  undecided(
    tx: Tx,
    workspaceId: string,
    jobId?: string,
  ): Promise<{ jobId: string; ownerUserId: string; job: PublicJob }[]>;
  /** The same of every workspace in one public read, without job or owner. */
  undecidedEverywhere(): Promise<{ workspaceId: string; job: PublicJob }[]>;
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

  return {
    listFlagged: (workspaceId) => p.inWorkspace(workspaceId, async (tx) => flagged(await p.undecided(tx, workspaceId))),

    flaggedEverywhere: async () =>
      (await p.undecidedEverywhere()).flatMap(({ workspaceId, job }) =>
        listingFlags(job).length ? [{ workspaceId, postedAt: job.postedAt }] : [],
      ),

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
        await alongside?.(tx);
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
