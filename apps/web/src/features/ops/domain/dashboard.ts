// The console home's stat tiles (AIV-P2-051, ADR-012 point 6): platform counts only, never a name. Pure (ADR-003).
import { listedStatus, type AiTokenUse, type ListedStatus, type WorkspaceStatusFact } from '@credalent/workspaces';
import { daysWaiting } from './workspaces.ts';

/**
 * Each read on its own: `null` means that read failed, so only its tile shows the error; `undefined` means the
 * operator's role may not see it (AIV-P2-199), so it was not read and its tile is not drawn.
 */
export type DashboardReads = {
  workspaces: WorkspaceStatusFact[] | null | undefined;
  /** Today's usage per workspace (null for one gone since the list); null when any read failed. */
  ai: (AiTokenUse | null)[] | null | undefined;
  /** The live master data version. */
  catalogue: { version: number } | null | undefined;
  /** Deletion requests not done, and those past their date (AIV-P1-404). */
  privacy: { open: number; overdue: number } | null | undefined;
};

export type DashboardView = {
  /** Every status with its count, in STATUS_TILES order; null when the read failed. */
  statuses: { status: ListedStatus; count: number }[] | null | undefined;
  /** Whole days the oldest workspace waiting for approval has waited; null when none waits. */
  oldestWaitingDays: number | null;
  /** `tokens` null: no AI call today, "Not yet available", never an invented 0. */
  ai: { tokens: number | null; nearBudget: number; atBudget: number } | null | undefined;
  /** The live version. */
  catalogue: { version: number } | null | undefined;
  privacy: DashboardReads['privacy'];
};

/** The status tiles in the order an operator acts on them (AIV-P2-051). */
export const STATUS_TILES = [
  'active',
  'trial_ended',
  'pending_approval',
  'suspended',
  'rejected',
] as const satisfies ListedStatus[];

/** A workspace at or above this share of its daily budget counts as near it (below 100%). */
const NEAR_BUDGET = 0.8;

/** Where a status tile leads: the approvals page for the waiting ones, for a role that may approve (AIV-P2-199). */
export const statusHref = (status: ListedStatus, mayApprove = true) =>
  status === 'pending_approval' && mayApprove
    ? ('/ops/approvals' as const)
    : (`/ops/workspaces?status=${status}` as const);
export const AI_SORTED_HREF = '/ops/workspaces?sort=ai' as const;

const todayTokens = (u: AiTokenUse) => u.days[0]?.tokens ?? 0;
const share = (u: AiTokenUse) => todayTokens(u) / u.dailyBudget;

export function dashboardView({ workspaces, ai, catalogue, privacy }: DashboardReads, now: Date): DashboardView {
  const waiting = workspaces?.filter((w) => w.status === 'pending_approval') ?? [];
  const oldest = waiting.reduce<Date | null>((min, w) => (min && min <= w.createdAt ? min : w.createdAt), null);
  const used = ai?.filter((u) => u !== null) ?? [];
  const tokens = used.reduce((sum, u) => sum + todayTokens(u), 0);
  return {
    statuses:
      workspaces &&
      STATUS_TILES.map((status) => ({
        status,
        count: workspaces.filter((w) => listedStatus(w) === status).length,
      })),
    oldestWaitingDays: oldest && daysWaiting(oldest, now),
    ai: ai && {
      tokens: tokens > 0 ? tokens : null,
      nearBudget: used.filter((u) => share(u) >= NEAR_BUDGET && share(u) < 1).length,
      atBudget: used.filter((u) => share(u) >= 1).length,
    },
    catalogue,
    privacy,
  };
}
