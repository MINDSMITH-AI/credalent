import type { Tx } from '@credalent/db/client';
import { and, eq } from 'drizzle-orm';
import type { OfferStore } from '../application/offers.ts';
import { timeOffers } from './schema.ts';

/** Time offers (AIV-P1-312) over a workspace-scoped transaction: the workspace filter, then row-level security. */
export function offerStore(tx: Tx): OfferStore {
  return {
    async save(offer) {
      const { interviewId: _id, workspaceId: _workspace, ...values } = offer;
      await tx
        .insert(timeOffers)
        .values(offer)
        .onConflictDoUpdate({
          target: timeOffers.interviewId,
          set: values,
          setWhere: eq(timeOffers.workspaceId, offer.workspaceId),
        });
    },
    async findByHash(workspaceId, tokenHash) {
      const [row] = await tx
        .select()
        .from(timeOffers)
        .where(and(eq(timeOffers.workspaceId, workspaceId), eq(timeOffers.tokenHash, tokenHash)));
      return row ?? null;
    },
    async markPicked(workspaceId, interviewId, at) {
      await tx
        .update(timeOffers)
        .set({ pickedAt: at })
        .where(and(eq(timeOffers.workspaceId, workspaceId), eq(timeOffers.interviewId, interviewId)));
    },
    list: (workspaceId) => tx.select().from(timeOffers).where(eq(timeOffers.workspaceId, workspaceId)),
  };
}
