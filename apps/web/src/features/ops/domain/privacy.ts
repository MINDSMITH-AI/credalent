// The deletion request queue's rules and row (AIV-P1-404). Pure: no React, no I/O (ADR-003).
import { z } from 'zod';

/** A request is due 30 days after it was asked: the workspace contract's SLA. */
export const DELETION_SLA_DAYS = 30;
const DAY = 24 * 60 * 60_000;

export const DELETION_STATUSES = ['open', 'in_progress', 'done'] as const;
export type DeletionStatus = (typeof DELETION_STATUSES)[number];

/** Opaque ids and times only, with the workspace's name: never the candidate's name or contact. */
export type DeletionRow = {
  workspaceId: string;
  workspaceName: string;
  requestId: string;
  personId: string;
  requestedAt: Date;
  dueAt: Date;
  /** Whole days left until it is due, 0 on the day. */
  daysLeft: number;
  overdue: boolean;
  status: DeletionStatus;
  /** The operator who set the status; null while no one has. */
  handledBy: string | null;
};

export function deletionDue(requestedAt: Date, status: DeletionStatus, now: Date) {
  const dueAt = new Date(requestedAt.getTime() + DELETION_SLA_DAYS * DAY);
  const left = dueAt.getTime() - now.getTime();
  return { dueAt, daysLeft: Math.max(0, Math.ceil(left / DAY)), overdue: status !== 'done' && left < 0 };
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
