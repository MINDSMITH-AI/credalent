// The one thing "Pilot, today" changes: the day the Owner decides about charging, with a reason for the audit log. Pure.
import { MIN_REASON_LENGTH } from '@credalent/workspaces';
import { z } from 'zod';

export const decisionDaySchema = z.object({
  day: z.iso.date(),
  reason: z.string().trim().min(MIN_REASON_LENGTH).max(500),
});
export type DecisionDayInput = z.input<typeof decisionDaySchema>;

export type DecisionDayView = {
  /** The day stored now; null while none is set. */
  current: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  day: string;
  onDayChange: (day: string) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<void>;
  done: boolean;
};
