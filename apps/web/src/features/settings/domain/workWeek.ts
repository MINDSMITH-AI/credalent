// The work week of the workspace (AIV-P1-354). Pure: no React, no I/O (ADR-003). The rule (a known week and a reason of
// 1 to 500 characters) is the workspaces module's; the server action validates with the same schema.
import { CONNECTOR_REASON_MAX, WORK_WEEKS, workWeekChangeSchema, type WorkWeek } from '@credalent/workspaces';

export { CONNECTOR_REASON_MAX as WORK_WEEK_REASON_MAX, WORK_WEEKS, workWeekChangeSchema };
export type { WorkWeek };

/** What the "Work week" row shows and does; the controller hook builds it and the component renders it. */
export type WorkWeekView = {
  saved: WorkWeek;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The week chosen in the preview, not yet saved. */
  draft: WorkWeek;
  onDraftChange: (week: WorkWeek) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  /** Shown once a confirm was tried with no reason. */
  reasonError: boolean;
  /** Resolves false (nothing tried) with no reason; rejects when the change was not saved. */
  onConfirm: () => Promise<boolean>;
};
