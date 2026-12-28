import { undoOpen } from '../domain/handOver.ts';
import {
  activeRole,
  ownerChangeApplyAt,
  ownerChangeHolds,
  ownerChangeRefusal,
  ownerOf,
  type OwnerChange,
  type OwnerChangeFacts,
} from '../domain/ownerChange.ts';
import { ForbiddenError, type Action } from '../domain/permissions.ts';
import { MIN_REASON_LENGTH, WorkspaceError, type Member, type Workspace } from '../domain/workspace.ts';
import type { WorkspaceContext } from './context.ts';
import type { WorkspaceStore } from './workspaces.ts';

export type OwnerChangePorts<Tx> = {
  inWorkspace<T>(workspaceId: string, work: (store: WorkspaceStore, tx: Tx) => Promise<T>): Promise<T>;
  storeFor(tx: Tx): WorkspaceStore;
  now(): Date;
  authorize(ctx: WorkspaceContext<Tx>, action: Action): Promise<void>;
};

/** The two operators come from their sessions and the agreed request, never a form. */
export type ReplaceOwnerInput = {
  askedBy: string;
  agreedBy: string;
  workspaceId: string;
  toUserId: string;
  reason: string;
  /** The owner's email can be sent here (OUTBOUND): without it a workspace that has an owner is refused. */
  ownerCanBeTold: boolean;
};

/** What `replaceOwner` did: the change waits for the owner's 3 days, or a workspace with no owner got one at once. */
export type OwnerReplacement =
  { kind: 'waiting'; fromUserId: string; toUserId: string; applyAt: Date } | { kind: 'given'; toUserId: string };

const subject = (workspaceId: string) => ({ type: 'workspace', id: workspaceId }) as const;

/**
 * An operator replaces a company's owner who has left, or gives a workspace with no owner one (ADR-029 points 6 and 10,
 * AIV-P2-205). Callers check the platformOperator policy and the second person's agreement; the rules about the
 * workspace's own people are checked here, under the members lock, and every step is audited last.
 */
export function ownerChangeUseCases<Tx>({ inWorkspace, storeFor, now, authorize }: OwnerChangePorts<Tx>) {
  const factsOf = async (store: WorkspaceStore, workspace: Workspace, members: Member[]): Promise<OwnerChangeFacts> => {
    const waiting = await store.readOwnerChange(workspace.id);
    return {
      status: workspace.status,
      ownerUserId: ownerOf(members),
      adminIds: members.filter((m) => m.status === 'active' && m.role === 'admin').map((m) => m.userId),
      waiting: waiting && { toUserId: waiting.toUserId, applyAt: waiting.applyAt },
      undoOpen: undoOpen(await store.readHandOver(workspace.id), members, now()),
    };
  };
  return {
    /** The owner, the active admins and a change that waits, as the system: ids only. Null for no such workspace. */
    ownerChangeFacts: (workspaceId: string): Promise<OwnerChangeFacts | null> =>
      inWorkspace(workspaceId, async (store) => {
        const workspace = await store.findWorkspace(workspaceId);
        return workspace && factsOf(store, workspace, await store.listMembers(workspaceId));
      }),

    /**
     * Two operators agreed to make `toUserId`, an active admin of this workspace, its owner. With an owner, nothing
     * changes yet: the change waits `OWNER_CHANGE_WAIT_DAYS` and the owner can stop it; `alongside` queues the owner's
     * email in this transaction, and where it cannot be sent (`ownerCanBeTold` false) the change is refused. With no
     * owner there is nobody to wait for: the admin becomes the owner at once. `alongside` runs before the audit
     * entries, which are last, in the workspace's log as the operator who asked and in the platform log. Throws
     * `WorkspaceError` (`reason_required`, `not_found`, `status_conflict`, `not_admin`, `undo_open`,
     * `owner_change_waiting`, `owner_not_told`) and `ForbiddenError` when one person both asked and agreed.
     */
    async replaceOwner(
      input: ReplaceOwnerInput,
      alongside?: (tx: Tx, replacement: OwnerReplacement) => Promise<void>,
    ): Promise<OwnerReplacement> {
      const { askedBy, agreedBy, workspaceId, toUserId } = input;
      const reason = input.reason.trim();
      if (reason.length < MIN_REASON_LENGTH) throw new WorkspaceError('reason_required');
      // SAFETY: nobody changes an owner alone (ADR-029 point 6), whatever the caller checked.
      if (askedBy === agreedBy) throw new ForbiddenError();
      return inWorkspace(workspaceId, async (store, tx) => {
        const workspace = await store.findWorkspace(workspaceId);
        if (!workspace) throw new WorkspaceError('not_found');
        const facts = await factsOf(store, workspace, await store.lockMembers(workspaceId));
        const refusal = ownerChangeRefusal(facts, toUserId, input.ownerCanBeTold);
        if (refusal) throw new WorkspaceError(refusal);
        const fromUserId = facts.ownerUserId;
        if (!fromUserId) {
          await store.updateRole(workspaceId, toUserId, 'owner');
          // A request left from an owner who is gone names nobody who could answer it.
          const handOver = await store.readHandOver(workspaceId);
          await store.deleteHandOver(workspaceId);
          const given = { kind: 'given', toUserId } as const;
          await alongside?.(tx, given);
          await store.operatorAudit(workspaceId, askedBy, {
            action: 'owner.changed',
            subject: subject(workspaceId),
            note: reason,
            after: { ownerUserId: toUserId, agreedBy, ...(handOver && { handOverEnded: true }) },
          });
          return given;
        }
        const applyAt = ownerChangeApplyAt(now());
        await store.writeOwnerChange(workspaceId, { fromUserId, toUserId, askedBy, agreedBy, applyAt });
        const waiting = { kind: 'waiting', fromUserId, toUserId, applyAt } as const;
        await alongside?.(tx, waiting);
        await store.operatorAudit(workspaceId, askedBy, {
          action: 'owner.change_waiting',
          subject: subject(workspaceId),
          note: reason,
          before: { ownerUserId: fromUserId },
          after: { ownerUserId: toUserId, agreedBy },
        });
        return waiting;
      });
    },

    /** The change that would replace the caller as owner, for their "Stop this change"; null for anyone else. */
    async getOwnerChange(ctx: WorkspaceContext<Tx>): Promise<Pick<OwnerChange, 'toUserId' | 'applyAt'> | null> {
      await authorize(ctx, 'member.invite');
      const change = await storeFor(ctx.tx).readOwnerChange(ctx.workspaceId);
      return change?.fromUserId === ctx.userId ? { toUserId: change.toUserId, applyAt: change.applyAt } : null;
    },

    /**
     * "Stop this change": the owner it would replace ends it, and it is never applied. `told` runs in the same
     * transaction with the two operators' ids, before the audit entries (the workspace's log, then the platform log, as
     * the owner). `ForbiddenError` for anyone else, and when no change waits.
     */
    async stopOwnerChange(
      ctx: WorkspaceContext<Tx>,
      told?: (change: Pick<OwnerChange, 'askedBy' | 'agreedBy'>) => Promise<void>,
    ): Promise<void> {
      await authorize(ctx, 'owner.hand_over');
      const store = storeFor(ctx.tx);
      const members = await store.lockMembers(ctx.workspaceId);
      const change = await store.readOwnerChange(ctx.workspaceId);
      // SAFETY: only the owner the change would replace stops it. `ctx.role` was read before the lock.
      if (change?.fromUserId !== ctx.userId || activeRole(members, ctx.userId) !== 'owner') throw new ForbiddenError();
      await store.deleteOwnerChange(ctx.workspaceId);
      await told?.(change);
      const entry = {
        action: 'owner.change_stopped',
        subject: subject(ctx.workspaceId),
        after: { ownerChangeEnded: 'stopped' },
      } as const;
      await store.audit(ctx.workspaceId, ctx.userId, entry);
      await store.platformAudit({ ...entry, actorId: ctx.userId });
    },

    /**
     * The worker's step, as the system: applies the workspace's change once its days have passed, under the members
     * lock, re-checking both people and the workspace. The owner becomes an admin and the chosen admin the owner; a
     * hand-over request of the old owner ends with it. A change whose people or workspace are no longer as agreed is
     * cancelled and nothing else changes. Either way the row goes, so a second run finds nothing. `applied` runs in the
     * transaction before the audit entries, written as the operator who asked.
     */
    applyOwnerChange: (
      workspaceId: string,
      applied?: (tx: Tx, change: OwnerChange) => Promise<void>,
    ): Promise<'none' | 'applied' | 'cancelled'> =>
      inWorkspace(workspaceId, async (store, tx) => {
        // Most workspaces have none: looked for first, so the pass takes no lock there.
        if (!(await store.readOwnerChange(workspaceId))) return 'none';
        const members = await store.lockMembers(workspaceId);
        // Read again under the lock: the owner's stop may have committed first.
        const change = await store.readOwnerChange(workspaceId);
        // SAFETY: never before the owner's days to stop it have passed.
        if (!change || now() < change.applyAt) return 'none';
        const workspace = await store.findWorkspace(workspaceId);
        await store.deleteOwnerChange(workspaceId);
        const ended =
          workspace?.status !== 'active'
            ? 'workspace_not_active'
            : !ownerChangeHolds(change, members)
              ? 'people_changed'
              : null;
        if (ended) {
          await store.operatorAudit(workspaceId, change.askedBy, {
            action: 'owner.change_cancelled',
            subject: subject(workspaceId),
            after: { ownerChangeEnded: ended },
          });
          return 'cancelled';
        }
        // The owner first becomes an admin: the workspace never holds two owners (`member_one_owner`).
        await store.updateRole(workspaceId, change.fromUserId, 'admin');
        await store.updateRole(workspaceId, change.toUserId, 'owner');
        const handOver = await store.readHandOver(workspaceId);
        await store.deleteHandOver(workspaceId);
        await applied?.(tx, change);
        await store.operatorAudit(workspaceId, change.askedBy, {
          action: 'owner.changed',
          subject: subject(workspaceId),
          before: { ownerUserId: change.fromUserId },
          after: {
            ownerUserId: change.toUserId,
            previousOwnerRole: 'admin',
            agreedBy: change.agreedBy,
            // The old owner's open request, or an undo, named people who no longer hold those roles.
            ...(handOver && { handOverEnded: true }),
          },
        });
        return 'applied';
      }),
  };
}
