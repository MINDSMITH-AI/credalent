import type { Tx } from '@credalent/db/client';
import { and, desc, eq, isNotNull, isNull, min } from 'drizzle-orm';
import type { ListingDecision, ListingDecisionStore } from '../application/moderation.ts';
import { listingDecision, publicJob } from './schema.ts';

const inJob = (workspaceId: string, jobId: string) =>
  and(eq(listingDecision.workspaceId, workspaceId), eq(listingDecision.jobId, jobId));
const openAppeal = and(isNotNull(listingDecision.appealedAt), isNull(listingDecision.outcome));

/** The decisions an owner may appeal and their appeals (AIV-P5-062), in the workspace's scoped transaction. */
export function listingDecisionStore(tx: Tx): ListingDecisionStore {
  /** The listing's `appealed_at` marker, from its open appeals as they are now. The caller holds the job row's lock. */
  async function markListing({ workspaceId, jobId }: Pick<ListingDecision, 'workspaceId' | 'jobId'>) {
    const [open] = await tx
      .select({ at: min(listingDecision.appealedAt) })
      .from(listingDecision)
      .where(and(inJob(workspaceId, jobId), openAppeal));
    await tx
      .update(publicJob)
      .set({ appealedAt: open?.at ?? null })
      .where(and(eq(publicJob.workspaceId, workspaceId), eq(publicJob.jobId, jobId)));
  }

  return {
    async add(row) {
      await tx.insert(listingDecision).values(row);
    },
    async get(workspaceId, jobId, id) {
      const [row] = await tx
        .select()
        .from(listingDecision)
        .where(and(inJob(workspaceId, jobId), eq(listingDecision.id, id)));
      return row ?? null;
    },
    async latestId(workspaceId, jobId) {
      const [row] = await tx
        .select({ id: listingDecision.id })
        .from(listingDecision)
        .where(inJob(workspaceId, jobId))
        .orderBy(desc(listingDecision.decidedAt), desc(listingDecision.id))
        .limit(1);
      return row?.id ?? null;
    },
    openAppeals: (workspaceId) =>
      tx
        .select()
        .from(listingDecision)
        .where(and(eq(listingDecision.workspaceId, workspaceId), openAppeal))
        .orderBy(listingDecision.appealedAt, listingDecision.id),
    async appeal(decision, { by, at, explanation }) {
      await tx
        .update(listingDecision)
        .set({ appealedBy: by, appealedAt: at, explanation })
        .where(and(eq(listingDecision.workspaceId, decision.workspaceId), eq(listingDecision.id, decision.id)));
      await markListing(decision);
    },
    async decide(decision, { by, at, outcome, reason }) {
      await tx
        .update(listingDecision)
        .set({ outcome, outcomeReason: reason, outcomeBy: by, outcomeAt: at })
        .where(and(eq(listingDecision.workspaceId, decision.workspaceId), eq(listingDecision.id, decision.id)));
      await markListing(decision);
    },
  };
}
