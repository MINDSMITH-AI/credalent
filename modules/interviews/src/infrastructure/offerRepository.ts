import type { Tx } from '@credalent/db/client';
import { and, eq, isNull } from 'drizzle-orm';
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
    async find(workspaceId, interviewId) {
      const [row] = await tx
        .select()
        .from(timeOffers)
        .where(and(eq(timeOffers.workspaceId, workspaceId), eq(timeOffers.interviewId, interviewId)));
      return row ?? null;
    },
    async findByHash(workspaceId, tokenHash) {
      const [row] = await tx
        .select()
        .from(timeOffers)
        .where(and(eq(timeOffers.workspaceId, workspaceId), eq(timeOffers.tokenHash, tokenHash)));
      return row ?? null;
    },
    async remove(workspaceId, interviewId) {
      await tx
        .delete(timeOffers)
        .where(and(eq(timeOffers.workspaceId, workspaceId), eq(timeOffers.interviewId, interviewId)));
    },
    async markPicked(workspaceId, interviewId, at) {
      await tx
        .update(timeOffers)
        .set({ pickedAt: at })
        .where(and(eq(timeOffers.workspaceId, workspaceId), eq(timeOffers.interviewId, interviewId)));
    },
    async markUndelivered(workspaceId, offerId, at) {
      const marked = await tx
        .update(timeOffers)
        .set({ undeliveredAt: at })
        .where(and(eq(timeOffers.workspaceId, workspaceId), eq(timeOffers.id, offerId)))
        .returning({ id: timeOffers.id });
      return marked.length === 1;
    },
    async setInterviewer(workspaceId, interviewId, from, to) {
      const moved = await tx
        .update(timeOffers)
        .set({ interviewerUserId: to })
        .where(
          and(
            eq(timeOffers.workspaceId, workspaceId),
            eq(timeOffers.interviewId, interviewId),
            eq(timeOffers.interviewerUserId, from),
            isNull(timeOffers.pickedAt),
          ),
        )
        .returning({ id: timeOffers.id });
      return moved.length === 1;
    },
    list: (workspaceId) => tx.select().from(timeOffers).where(eq(timeOffers.workspaceId, workspaceId)),
  };
}
