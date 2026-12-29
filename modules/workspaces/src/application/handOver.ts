import type { Tx as DbTx } from '@credalent/db';
import { canAccept, canUndo, undoEnds, undoOpen, type HandOver } from '../domain/handOver.ts';
import { WorkspaceError, type Member } from '../domain/workspace.ts';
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
  /** The old owner can still undo: until then the new owner asks nobody else. */
  undoOpen: boolean;
};

/** What happens beside a hand-over's request, in its own transaction: the app tells the asked admin in the bell. */
export type HandOverHooks = {
  asked?(tx: DbTx, workspaceId: string, toUserId: string): Promise<void>;
  /** Nobody is waited on any more: answered, taken back, replaced, or ended with the admin's role or the owner's. */
  closed?(tx: DbTx, workspaceId: string): Promise<void>;
};

/**
 * SAFETY: the store, telling the hooks of every write of the request (AIV-P2-233): every way a request starts or stops
 * waiting goes through `writeHandOver` or `deleteHandOver`, so none can forget the bell. In the caller's transaction,
 * before its audit entry. Asking again closes the old row first: one open notification, unread.
 */
export const tellingHandOver = (store: WorkspaceStore, tx: DbTx, hooks: HandOverHooks): WorkspaceStore => ({
  ...store,
  async writeHandOver(workspaceId, handOver) {
    await store.writeHandOver(workspaceId, handOver);
    await hooks.closed?.(tx, workspaceId);
    if (handOver.status === 'asked') await hooks.asked?.(tx, workspaceId, handOver.toUserId);
  },
  async deleteHandOver(workspaceId) {
    await store.deleteHandOver(workspaceId);
    await hooks.closed?.(tx, workspaceId);
  },
});

/**
 * SAFETY: refuses (`undo_open`) to demote, pause or remove the old owner while they can still undo the hand-over (AIV-P2-206):
 * the 7 days end only by the clock or by the old owner giving the undo up. Called under the members lock, before any write.
 */
export async function assertUndoKept(
  store: WorkspaceStore,
  workspaceId: string,
  members: Member[],
  userId: string,
  now: Date,
) {
  const handOver = await store.readHandOver(workspaceId);
  if (undoOpen(handOver, members, now) && handOver.fromUserId === userId) throw new WorkspaceError('undo_open');
}

/**
 * Ends an open request to `userId`, who is being removed or paused or stops being an admin (AIV-P2-206): the owner is told to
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

/**
 * SAFETY: ends the workspace's waiting change of owner for good (AIV-P2-205): the workspace stops being active (the
 * owner could not stop it there, so its days must not run out meanwhile), or one of its two people stops being who
 * they were (`onlyFor`: only when the change names this person as the admin chosen). Making them an admin again, or
 * reactivating the workspace, brings nothing back. Called under the lock its caller holds (the workspace row for a
 * status change, the members for the rest), before the caller's own audit entry; audited in both logs as the operator
 * who asked.
 */
export async function endOwnerChange(
  store: WorkspaceStore,
  workspaceId: string,
  ended: 'workspace_not_active' | 'people_changed',
  onlyFor?: string,
) {
  const change = await store.readOwnerChange(workspaceId);
  if (!change || (onlyFor !== undefined && change.toUserId !== onlyFor)) return;
  // Two endings at once (a suspension and the person's demotion): the one that finds nothing left records nothing.
  if (!(await store.deleteOwnerChange(workspaceId))) return;
  await store.operatorAudit(workspaceId, change.askedBy, {
    action: 'owner.change_cancelled',
    subject: { type: 'workspace', id: workspaceId },
    after: { ownerChangeEnded: ended },
  });
}

/** The two swap roles: the owner first becomes an admin, as the workspace never holds two owners (`member_one_owner`). */
export const swap = async (store: WorkspaceStore, workspaceId: string, owner: string, next: string) => {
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
        undoOpen: undoOpen(handOver, members, now()),
      };
    },

    /**
     * The owner only: asks one active admin to become the owner. Nothing else changes until they say yes. Asking again
     * replaces the request. `ForbiddenError` for anyone who is not an active admin of this workspace, and for a caller
     * who stopped being the owner while this call waited for the members lock. `undo_open` while the old owner can
     * still undo the last hand-over.
     */
    async askHandOver(ctx: WorkspaceContext<Tx>, toUserId: string): Promise<void> {
      await authorize(ctx, 'owner.hand_over');
      const store = storeFor(ctx.tx);
      const members = await store.lockMembers(ctx.workspaceId);
      const roleOf = (userId: string) => members.find((m) => m.userId === userId && m.status === 'active')?.role;
      // SAFETY: `ctx.role` was read before the lock: a hand-over accepted meanwhile made the caller an admin.
      if (roleOf(ctx.userId) !== 'owner' || roleOf(toUserId) !== 'admin') throw new ForbiddenError();
      if (undoOpen(await store.readHandOver(ctx.workspaceId), members, now())) throw new WorkspaceError('undo_open');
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
     * The owner takes an open or ended request back, the asked admin says no, or the old owner gives up the undo of an
     * accepted hand-over while it is still open ("I do not need to undo"): the request goes and nothing else changes.
     * `ForbiddenError` for anyone else, when there is no such request, and for an undo that already ran out.
     */
    async endHandOver(ctx: WorkspaceContext<Tx>): Promise<void> {
      await authorize(ctx, 'owner.hand_over_answer');
      const store = storeFor(ctx.tx);
      const members = await store.lockMembers(ctx.workspaceId);
      const handOver = await store.readHandOver(ctx.workspaceId);
      const mine = handOver?.fromUserId === ctx.userId;
      const isOwner = members.some((m) => m.userId === ctx.userId && m.status === 'active' && m.role === 'owner');
      const reason = !handOver
        ? null
        : handOver.status === 'accepted'
          ? canUndo(handOver, members, ctx.userId, now()) && 'undo_given_up'
          : mine && isOwner
            ? 'cancelled'
            : handOver.toUserId === ctx.userId && 'declined';
      if (!handOver || !reason) throw new ForbiddenError();
      await store.deleteHandOver(ctx.workspaceId);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'owner.hand_over_ended',
        subject: { type: 'member', id: handOver.toUserId },
        after: { reason },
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
      // The company chose its own owner: a change operators agreed to names an owner who no longer is one (AIV-P2-205).
      await endOwnerChange(store, ctx.workspaceId, 'people_changed');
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
