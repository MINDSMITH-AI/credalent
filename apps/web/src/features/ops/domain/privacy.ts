// The deletion request queue's rules and row (AIV-P1-404). Pure: no React, no I/O (ADR-003).
import { z } from 'zod';

/** A request is due 30 days after it was asked: the workspace contract's SLA. */
export const DELETION_SLA_DAYS = 30;
const DAY = 24 * 60 * 60_000;

export const DELETION_STATUSES = ['open', 'in_progress', 'done'] as const;
export type DeletionStatus = (typeof DELETION_STATUSES)[number];

/** A request this old, and not done or overdue, reads "Due soon" (AIV-P5-018). */
export const DELETION_DUE_SOON_DAYS = 25;

/** One workspace's part of a request: opaque ids and times only. Never the candidate's person id, name or contact. */
export type DeletionItem = {
  workspaceId: string;
  workspaceName: string;
  requestId: string;
  /** Shared by the requests one "Delete my account and data" recorded; null when asked in one workspace. */
  accountRequestId: string | null;
  requestedAt: Date;
  status: DeletionStatus;
  /** The operator who set the status; null while no one has. */
  handledBy: string | null;
  /** When the erasure finished, or an operator marked it done; null until then. */
  completedAt: Date | null;
  /** A person approved its erasure: it can no longer be marked by hand. */
  approved: boolean;
};

export type DeletionRow = {
  /** The one workspace's; `requestId` and it name what "Change status" changes. */
  workspaceId: string;
  /** Null when the request reaches several workspaces. */
  workspaceName: string | null;
  requestId: string;
  requestedAt: Date;
  ageDays: number;
  /** Workspaces done, out of the workspaces the request reaches. A workspace is done when all its records are. */
  done: number;
  total: number;
  dueAt: Date;
  /** Whole days left until it is due, 0 on the day. */
  daysLeft: number;
  overdue: boolean;
  dueSoon: boolean;
  status: DeletionStatus;
  handledBy: string | null;
  completedAt: Date | null;
  /** One record's request that nobody approved: an operator records where it stands. */
  changeable: boolean;
};

export function deletionDue(requestedAt: Date, status: DeletionStatus, now: Date) {
  const dueAt = new Date(requestedAt.getTime() + DELETION_SLA_DAYS * DAY);
  const left = dueAt.getTime() - now.getTime();
  const ageDays = Math.floor((now.getTime() - requestedAt.getTime()) / DAY);
  const overdue = status !== 'done' && left < 0;
  return {
    dueAt,
    daysLeft: Math.max(0, Math.ceil(left / DAY)),
    overdue,
    dueSoon: status !== 'done' && !overdue && ageDays >= DELETION_DUE_SOON_DAYS,
    ageDays,
  };
}

/** The queue's rows, oldest first: one per request, an account deletion's workspaces together. */
export function deletionRows(items: readonly DeletionItem[], now: Date): DeletionRow[] {
  const groups = Map.groupBy(items, (i) => i.accountRequestId ?? i.requestId);
  return [...groups]
    .flatMap(([groupId, parts]) => {
      const [first] = parts.toSorted((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime());
      if (!first) return [];
      const single = parts.length === 1;
      // One account can hold two person records in one workspace, so count workspaces, not records.
      const workspaces = [...Map.groupBy(parts, (p) => p.workspaceId).values()];
      const done = workspaces.filter((w) => w.every((p) => p.status === 'done')).length;
      const status: DeletionStatus =
        done === workspaces.length ? 'done' : parts.some((p) => p.status !== 'open') ? 'in_progress' : 'open';
      return [
        {
          workspaceId: first.workspaceId,
          workspaceName: workspaces.length === 1 ? first.workspaceName : null,
          requestId: single ? first.requestId : groupId,
          requestedAt: first.requestedAt,
          done,
          total: workspaces.length,
          status,
          handledBy: single ? first.handledBy : null,
          completedAt:
            status === 'done' ? new Date(Math.max(...parts.map((p) => p.completedAt?.getTime() ?? 0))) : null,
          changeable: single && !first.approved,
          ...deletionDue(first.requestedAt, status, now),
        },
      ];
    })
    .toSorted((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime());
}

/** The console home's counts: every request not done, and those of them past their date. */
export const deletionCounts = (rows: readonly { status: DeletionStatus; overdue: boolean }[]) => ({
  open: rows.filter((r) => r.status !== 'done').length,
  overdue: rows.filter((r) => r.overdue).length,
});

export const markDeletionSchema = z.object({
  workspaceId: z.uuid(),
  requestId: z.uuid(),
  status: z.enum(DELETION_STATUSES),
  reason: z.string().trim().min(1).max(500),
});
export type MarkDeletionRequest = z.input<typeof markDeletionSchema>;

/** One request's status change, as the card draws it. */
export type DeletionStatusView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: DeletionStatus;
  onStatusChange: (status: DeletionStatus) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  /** "Done" was refused: the request is approved and its erasure has not finished. */
  refused: boolean;
  /** `false` keeps the card open on the refusal. */
  onConfirm: () => Promise<void | false>;
};

/** What tells a request apart on screen: "Candidate · …abc" in the queue (AIV-P1-404) and the console's search. */
export const requestEnding = (requestId: string) => requestId.slice(-3);
