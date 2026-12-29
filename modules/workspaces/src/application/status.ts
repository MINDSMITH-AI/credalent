import type { NewEntry, PlatformAction } from '@credalent/audit';
import { canExtend, extendedTrialEnd, type TrialExtension } from '../domain/trial.ts';
import { MIN_REASON_LENGTH, STATUS_CHANGES, WorkspaceError, type StatusChange } from '../domain/workspace.ts';
import { endOwnerChange } from './handOver.ts';
import type { WorkspaceStore } from './workspaces.ts';

export type StatusPorts<Tx> = {
  inWorkspace<T>(workspaceId: string, work: (store: WorkspaceStore, tx: Tx) => Promise<T>): Promise<T>;
  now?: () => Date;
};

/**
 * An operator's change, from the console: the operator's identity user id comes from the session, never the form.
 * `reason` may be empty only for a change that needs none (approve).
 */
export type ChangeStatusInput = {
  operatorId: string;
  workspaceId: string;
  change: StatusChange;
  reason: string;
  /** The operator was told members see this reason when they typed it; only a suspension's is ever shown. */
  reasonForMembers?: boolean;
};

/** `expectedEndsOn` is the end day the preview showed: a second confirm, or a stale page, extends nothing. */
export type ExtendTrialInput = {
  operatorId: string;
  workspaceId: string;
  days: TrialExtension;
  expectedEndsOn: string;
  reason: string;
};

const SHOWN_TO_MEMBERS = { reasonForMembers: true };

/** Operator changes to a workspace's status (AIV-P2-037, ADR-012 points 6 to 8). Callers check the operator policy. */
export function statusUseCases<Tx>({ inWorkspace, now = () => new Date() }: StatusPorts<Tx>) {
  return {
    /**
     * Inside withWorkspace(<the workspace>) as the app role: lock the row, check it is still in the change's `from`
     * status, write the new one, run `alongside` in the same transaction, then audit last, in the workspace's log as
     * the operator and in the platform log. Throws `WorkspaceError` (`reason_required`, `not_found`, `status_conflict`).
     */
    async changeStatus(input: ChangeStatusInput, alongside?: (tx: Tx) => Promise<void>): Promise<void> {
      const { operatorId, workspaceId, change } = input;
      const reason = input.reason.trim();
      const { from, to, action, reason: needsReason } = STATUS_CHANGES[change];
      if (needsReason && reason.length < MIN_REASON_LENGTH) throw new WorkspaceError('reason_required');
      return inWorkspace(workspaceId, async (store, tx) => {
        const workspace = await store.lockWorkspaceStatus(workspaceId);
        if (!workspace) throw new WorkspaceError('not_found');
        // A second operator, or a stale page, may have changed it already: refuse rather than record a false "before".
        if (workspace.status !== from) throw new WorkspaceError('status_conflict');
        await store.updateStatus(workspaceId, to);
        // SAFETY: the owner cannot stop a change of owner in a workspace that is not active (AIV-P2-205).
        if (to !== 'active') await endOwnerChange(store, workspaceId, 'workspace_not_active');
        await alongside?.(tx);
        const entry: NewEntry & { action: PlatformAction } = {
          action,
          subject: { type: 'workspace', id: workspaceId },
          ...(reason && { note: reason }),
          before: { status: from },
          after: { status: to },
        };
        // AIV-P2-037: members see this reason on the paused page. A reason typed under "Members do not see it", a waiting
        // request's too, carries no flag and is never shown.
        const shown = to === 'suspended' && input.reasonForMembers;
        await store.operatorAudit(workspaceId, operatorId, entry, shown ? SHOWN_TO_MEMBERS : undefined);
      });
    },

    /**
     * Adds 7 or 14 days to a trial, 30 at most in all (AIV-P5-057), audited last in both logs as `changeStatus` is.
     * Throws `WorkspaceError` (`reason_required`, `not_found`, `no_trial`, `status_conflict`, `trial_cap`).
     */
    async extendTrial({ operatorId, workspaceId, days, expectedEndsOn, ...input }: ExtendTrialInput): Promise<void> {
      const reason = input.reason.trim();
      if (reason.length < MIN_REASON_LENGTH) throw new WorkspaceError('reason_required');
      await inWorkspace(workspaceId, async (store) => {
        const workspace = await store.lockWorkspaceStatus(workspaceId);
        if (!workspace) throw new WorkspaceError('not_found');
        const { trialEndsOn, trialExtendedDays } = workspace;
        if (!trialEndsOn) throw new WorkspaceError('no_trial');
        if (trialEndsOn !== expectedEndsOn) throw new WorkspaceError('status_conflict');
        if (!canExtend(trialExtendedDays, days)) throw new WorkspaceError('trial_cap');
        const endsOn = extendedTrialEnd(trialEndsOn, days, now());
        await store.updateTrial(workspaceId, endsOn, trialExtendedDays + days);
        await store.operatorAudit(workspaceId, operatorId, {
          action: 'workspace.trial_extended',
          subject: { type: 'workspace', id: workspaceId },
          note: reason,
          before: { trialEndsOn },
          after: { trialEndsOn: endsOn },
        });
      });
    },
  };
}
