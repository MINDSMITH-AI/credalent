// The reasoned, admin-only workspace choices: the work week (AIV-P1-354) and the time zone (AIV-P1-353). Pure: no React, no I/O (ADR-003). The rule (a known week and a reason of
// 1 to 500 characters) is the workspaces module's; the server action validates with the same schema.
import {
  CONNECTOR_REASON_MAX,
  TIME_ZONES,
  timeZoneChangeSchema,
  WORK_WEEKS,
  workWeekChangeSchema,
  type TimeZone,
  type WorkWeek,
} from '@credalent/workspaces';

export { CONNECTOR_REASON_MAX as REASON_MAX, TIME_ZONES, timeZoneChangeSchema, WORK_WEEKS, workWeekChangeSchema };
export type { TimeZone, WorkWeek };

/** What a choice row (work week, time zone) shows and does; the controller hook builds it and the component renders it. */
export type ChoiceView<T extends string = string> = {
  saved: T;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The choice made in the preview, not yet saved. */
  draft: T;
  onDraftChange: (choice: T) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  /** Shown once a confirm was tried with no reason. */
  reasonError: boolean;
  /** Resolves false (nothing tried) with no reason; rejects when the change was not saved. */
  onConfirm: () => Promise<boolean>;
};
