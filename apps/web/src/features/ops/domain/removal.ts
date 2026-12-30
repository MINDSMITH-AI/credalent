// The "Delete", "Restore" and "Cancel the planned end" cards (AIV-P2-240). Pure: no React, no I/O (ADR-003).

/** One reasoned change on the preview-confirm card. `failure` is the server's refusal code, `preview` what it loaded. */
export type RemovalView<P = undefined> = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preview: P | null;
  failure: string | null;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<void>;
  done: boolean;
};

/** A subscription end that has not arrived. */
export type PlannedEnd = { planName: string; endsOn: string; renewsOn: string };

export type PlanDeletionPreview = { name: string; workspaces: number; isDefault: boolean };

/** One row of a "Deleted" list; `at` is the Gulf day, `by` the operator's name. */
export type DeletedRow = {
  id: string;
  name: string;
  /** Where the name leads; absent for a plan. */
  href?: string;
  /** What was deleted: a plan's audience, or a subscription's plan. */
  what: string;
  at: string;
  by: string | null;
  reason: string;
};
