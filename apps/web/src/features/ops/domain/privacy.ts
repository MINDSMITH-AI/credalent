// The privacy request queue's rules and rows: deletion (AIV-P1-404), export and correct (AIV-P5-061). Pure: no React, no
// I/O (ADR-003).
import { z } from 'zod';

/** A request is due 30 days after it was asked: the workspace contract's SLA. */
export const DELETION_SLA_DAYS = 30;
const DAY = 24 * 60 * 60_000;

/** What "Change status" offers; "Done" is refused unless the erasure reported it (AIV-P5-086). */
export const DELETION_STATUSES = ['open', 'in_progress', 'done'] as const;
export type MarkedStatus = (typeof DELETION_STATUSES)[number];
export type DeletionStatus = MarkedStatus | 'closed';

/** How a request ends without an erasure from the console (AIV-P5-086). */
export const CLOSED_AS = ['deleted_by_hand', 'withdrawn'] as const;
export type ClosedAs = (typeof CLOSED_AS)[number];

/** An export or correct request's status (AIV-P5-061); `waiting` for the candidate to confirm it by email. */
export type DataStatus = 'waiting' | 'verified' | 'with_workspace' | 'preparing' | 'done' | 'lapsed' | 'closed';

/** Nothing is left to do: erased, closed without an erasure, or never confirmed. */
export const isFinished = ({ status }: { status: DeletionStatus | DataStatus }) =>
  status === 'done' || status === 'closed' || status === 'lapsed';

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
  closedAs: ClosedAs | null;
  /** The operator who set the status; null while no one has. */
  handledBy: string | null;
  /** When the erasure finished, or an operator closed it; null until then. */
  completedAt: Date | null;
  /** A person approved its erasure: it can no longer be marked by hand. */
  approved: boolean;
  /** Its approved erasure did not finish: it can be run again (AIV-P5-085). */
  stuck: boolean;
};

export type DeletionRow = {
  /** A deletion row has none: an export or correct row (`DataRequestRow`) names its own. */
  kind?: never;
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
  /** How a closed request ended; null otherwise. */
  closedAs: ClosedAs | null;
  handledBy: string | null;
  completedAt: Date | null;
  /** One record's request that nobody approved or closed: an operator records where it stands, or closes it. */
  changeable: boolean;
  /** Some of its data waits for a person's approval (AIV-P5-086). */
  approvable: boolean;
  stuck: boolean;
};

export function deletionDue(requestedAt: Date, status: DeletionStatus | DataStatus, now: Date) {
  const dueAt = new Date(requestedAt.getTime() + DELETION_SLA_DAYS * DAY);
  const left = dueAt.getTime() - now.getTime();
  const ageDays = Math.floor((now.getTime() - requestedAt.getTime()) / DAY);
  const finished = isFinished({ status });
  const overdue = !finished && left < 0;
  return {
    dueAt,
    daysLeft: Math.max(0, Math.ceil(left / DAY)),
    overdue,
    dueSoon: !finished && !overdue && ageDays >= DELETION_DUE_SOON_DAYS,
    ageDays,
  };
}

/** An export or correct request as the server lists it: opaque ids, a count and times, never what was asked. */
export type DataRequestItem = {
  requestId: string;
  kind: 'export' | 'correct';
  /** The last three characters of the opaque account id (ADR-012 point 7). */
  ending: string;
  status: DataStatus;
  requestedAt: Date;
  dueAt: Date;
  workspaces: number;
  /** The names of the workspaces that have still to mark a correction done. */
  waitingNames: string[];
  completedAt: Date | null;
};

export type DataRequestRow = Omit<DataRequestItem, 'workspaces'> & {
  total: number;
  ageDays: number;
  daysLeft: number;
  overdue: boolean;
  dueSoon: boolean;
};

/** The same due, overdue and "Due soon" rules as a deletion request (AIV-P5-018). */
export const dataRows = (items: readonly DataRequestItem[], now: Date): DataRequestRow[] =>
  items.map(({ workspaces, ...item }) => ({
    ...item,
    total: workspaces,
    ...deletionDue(item.requestedAt, item.status, now),
    // The request's own date, fixed when it was asked.
    dueAt: item.dueAt,
  }));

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
      const done = workspaces.filter((w) => w.every(isFinished)).length;
      const closedAs = parts.find((p) => p.closedAs)?.closedAs ?? null;
      const finished = done === workspaces.length;
      // "Done" says every part was erased, so one closed part makes the finished request closed.
      const status: DeletionStatus = finished
        ? closedAs
          ? 'closed'
          : 'done'
        : parts.some((p) => p.status !== 'open')
          ? 'in_progress'
          : 'open';
      return [
        {
          workspaceId: first.workspaceId,
          workspaceName: workspaces.length === 1 ? first.workspaceName : null,
          requestId: single ? first.requestId : groupId,
          requestedAt: first.requestedAt,
          done,
          total: workspaces.length,
          status,
          closedAs: finished ? closedAs : null,
          handledBy: single ? first.handledBy : null,
          completedAt: finished ? new Date(Math.max(...parts.map((p) => p.completedAt?.getTime() ?? 0))) : null,
          changeable: single && !first.approved && !finished,
          approvable: parts.some((p) => !p.approved && !isFinished(p)),
          stuck: parts.some((p) => p.stuck),
          ...deletionDue(first.requestedAt, status, now),
        },
      ];
    })
    .toSorted((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime());
}

/** The console home's counts: every request not finished, and those of them past their date. */
export const deletionCounts = (rows: readonly { status: DeletionStatus; overdue: boolean }[]) => ({
  open: rows.filter((r) => !isFinished(r)).length,
  overdue: rows.filter((r) => r.overdue).length,
});

export const markDeletionSchema = z.object({
  workspaceId: z.uuid(),
  requestId: z.uuid(),
  status: z.enum(DELETION_STATUSES),
  reason: z.string().trim().min(1).max(500),
});
export type MarkDeletionRequest = z.input<typeof markDeletionSchema>;

// The module refuses contact details in the reason, as for a deletion's.
export const closeCorrectionSchema = markDeletionSchema.pick({ requestId: true, reason: true }).strict();
export type CloseCorrectionRequest = z.input<typeof closeCorrectionSchema>;

/** "Close request" on a correction (AIV-P5-061), as its card draws it. */
export type CloseCorrectionView = DataRequestStartView & {
  reason: string;
  onReasonChange: (reason: string) => void;
};

export const closeDeletionSchema = markDeletionSchema.omit({ status: true }).extend({ as: z.enum(CLOSED_AS) });
export type CloseDeletionRequest = z.input<typeof closeDeletionSchema>;

/**
 * What confirming an erasure did: `partly` when some of its workspaces failed, `gone` when none was waiting any more
 * (closed, or already running, since the page was read).
 */
export type ErasureStart = 'started' | 'partly' | 'gone';

/** "Delete my data" or "Run again" on one request, as its card draws it. */
export type ErasureStartView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  problem: Exclude<ErasureStart, 'started'> | null;
  /** `false` keeps the card open on the problem. */
  onConfirm: () => Promise<void | false>;
};

/** "Close request", as its card draws it. */
export type CloseDeletionView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Empty until one is picked. */
  as: ClosedAs | '';
  onAsChange: (as: ClosedAs) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<void>;
};

/** One request's status change, as the card draws it. */
export type DeletionStatusView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: MarkedStatus;
  onStatusChange: (status: MarkedStatus) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  /** Refused: its approved erasure has not finished, or it cannot be "Done" because nothing was erased. */
  refused: 'erasing' | 'not_erased' | null;
  /** `false` keeps the card open on the refusal. */
  onConfirm: () => Promise<void | false>;
};

/** What tells a request apart on screen: "Candidate · …abc" in the queue (AIV-P1-404) and the console's search. */
export const requestEnding = (requestId: string) => requestId.slice(-3);

/** "Send to the workspaces" or "Prepare export" (AIV-P5-061), as its card draws it. */
export type DataRequestStartView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gone: boolean;
  /** `false` keeps the card open: the request no longer waits for this. */
  onConfirm: () => Promise<void | false>;
};
