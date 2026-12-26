import { canAccept, canUndo, undoEnds, type HandOver } from '../domain/handOver.ts';
import { ForbiddenError, type Action } from '../domain/permissions.ts';
import type { WorkspaceContext } from './context.ts';
import type { WorkspaceStore } from './workspaces.ts';

export type HandOverPorts<Tx> = {
  storeFor(tx: Tx): WorkspaceStore;
  now(): Date;
  authorize(ctx: WorkspaceContext<Tx>, action: Action): Promise<void>;
};

/** The workspace's hand-over request as the signed-in member may act on it. */
export type HandOverView = {
  handOver: HandOver | null;
  canAccept: boolean;
  canUndo: boolean;
  /** When the old owner's undo ends; null unless a hand-over was accepted. */
  undoEnds: Date | null;
};

/**
 * Ends an open request to `userId`, who is being removed or stops being an admin (AIV-P2-206): the owner is told to
 * choose again. Called under the members lock, before the caller's own audit entry.
 */
export async function endRequestTo(store: WorkspaceStore, workspaceId: string, actorUserId: string, userId: string) {
  const handOver = await store.readHandOver(workspaceId);
  if (handOver?.status !== 'asked' || handOver.toUserId !== userId) return;
  await store.writeHandOver(workspaceId, { ...handOver, status: 'ended' });
  await store.audit(workspaceId, actorUserId, {
    action: 'owner.hand_over_ended',
    subject: { type: 'member', id: userId },
    after: { reason: 'admin_gone' },
  });
}

/** The two swap roles: the owner first becomes an admin, as the workspace never holds two owners (`member_one_owner`). */
const swap = async (store: WorkspaceStore, workspaceId: string, owner: string, next: string) => {
  await store.updateRole(workspaceId, owner, 'admin');
  await store.updateRole(workspaceId, next, 'owner');
};

/**
 * Handing the workspace over to an admin (ADR-029 point 10, AIV-P2-206). Every step runs in the context's transaction
 * under the members lock, so two of them cannot interleave, and is audited last with ids and roles only.
 */
export function handOverUseCases<Tx>({ storeFor, now, authorize }: HandOverPorts<Tx>) {
  return {
    /** The owner and admins: the request and what the caller may do with it. */
    async getHandOver(ctx: WorkspaceContext<Tx>): Promise<HandOverView> {
      await authorize(ctx, 'member.invite');
      const store = storeFor(ctx.tx);
      const handOver = await store.readHandOver(ctx.workspaceId);
      const members = await store.listMembers(ctx.workspaceId);
      return {
        handOver,
        canAccept: canAccept(handOver, members, ctx.userId),
        canUndo: canUndo(handOver, members, ctx.userId, now()),
        undoEnds: handOver?.acceptedAt ? undoEnds(handOver.acceptedAt) : null,
      };
    },

    /**
     * The owner only: asks one active admin to become the owner. Nothing else changes until they say yes. Asking again
     * replaces the request, and ends the undo of an earlier hand-over. `ForbiddenError` for anyone who is not an
     * active admin of this workspace.
     */
    async askHandOver(ctx: WorkspaceContext<Tx>, toUserId: string): Promise<void> {
      await authorize(ctx, 'owner.hand_over');
      const store = storeFor(ctx.tx);
      const members = await store.lockMembers(ctx.workspaceId);
      if (members.find((m) => m.userId === toUserId && m.status === 'active')?.role !== 'admin')
        throw new ForbiddenError();
      await store.writeHandOver(ctx.workspaceId, {
        fromUserId: ctx.userId,
        toUserId,
        status: 'asked',
        acceptedAt: null,
      });
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'owner.hand_over_asked',
        subject: { type: 'member', id: toUserId },
      });
    },

    /**
     * The owner takes an open or ended request back, or the asked admin says no: the request goes and nothing else
     * changes. `ForbiddenError` for anyone else, and when there is no such request.
     */
    async endHandOver(ctx: WorkspaceContext<Tx>): Promise<void> {
      await authorize(ctx, 'owner.hand_over_answer');
      const store = storeFor(ctx.tx);
      await store.lockMembers(ctx.workspaceId);
      const handOver = await store.readHandOver(ctx.workspaceId);
      const asker = ctx.role === 'owner' && handOver?.fromUserId === ctx.userId;
      if (!handOver || handOver.status === 'accepted' || !(asker || handOver.toUserId === ctx.userId))
        throw new ForbiddenError();
      await store.deleteHandOver(ctx.workspaceId);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'owner.hand_over_ended',
        subject: { type: 'member', id: handOver.toUserId },
        after: { reason: asker ? 'cancelled' : 'declined' },
      });
    },

    /** The asked admin says yes: they become the owner and the old owner an admin. `ForbiddenError` for anyone else. */
    async acceptHandOver(ctx: WorkspaceContext<Tx>): Promise<void> {
      await authorize(ctx, 'owner.hand_over_answer');
      const store = storeFor(ctx.tx);
      const members = await store.lockMembers(ctx.workspaceId);
      const handOver = await store.readHandOver(ctx.workspaceId);
      if (!canAccept(handOver, members, ctx.userId)) throw new ForbiddenError();
      await swap(store, ctx.workspaceId, handOver.fromUserId, ctx.userId);
      await store.writeHandOver(ctx.workspaceId, { ...handOver, status: 'accepted', acceptedAt: now() });
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'owner.handed_over',
        subject: { type: 'workspace', id: ctx.workspaceId },
        before: { ownerUserId: handOver.fromUserId },
        after: { ownerUserId: ctx.userId, previousOwnerRole: 'admin' },
      });
    },

    /** The old owner, within 7 days of the hand-over: the two swap back. `ForbiddenError` for anyone else, or later. */
    async undoHandOver(ctx: WorkspaceContext<Tx>): Promise<void> {
      await authorize(ctx, 'owner.hand_over_answer');
      const store = storeFor(ctx.tx);
      const members = await store.lockMembers(ctx.workspaceId);
      const handOver = await store.readHandOver(ctx.workspaceId);
      if (!canUndo(handOver, members, ctx.userId, now())) throw new ForbiddenError();
      await swap(store, ctx.workspaceId, handOver.toUserId, ctx.userId);
      await store.deleteHandOver(ctx.workspaceId);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'owner.hand_over_undone',
        subject: { type: 'workspace', id: ctx.workspaceId },
        before: { ownerUserId: handOver.toUserId },
        after: { ownerUserId: ctx.userId, previousOwnerRole: 'admin' },
      });
    },
  };
}
