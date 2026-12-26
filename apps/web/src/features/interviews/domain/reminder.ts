import { z } from 'zod';
import { zonedParts, zonedToUtc } from './schedule.ts';

// AIV-P1-312: "Remind me at 17:00" about the member's own scorecard that is due.

const REMIND_AT = '17:00';

/** Today's 17:00 in the workspace's time zone, or null from then on: the reminder is for today. */
export function reminderTime(now: Date, timeZone: string): Date | null {
  const at = zonedToUtc(zonedParts(now.toISOString(), timeZone).date, REMIND_AT, timeZone);
  return at && at > now ? at : null;
}

export const reminderSchema = z.strictObject({ interviewId: z.uuid() });

/** A scorecard's one reminder: `set`, still to be sent, or `used`. */
export type ReminderState = 'set' | 'used';

/**
 * `late`: it is 17:00 or past. `changed`: the scorecard is not due, or no longer. `running`: the interview has not ended
 * yet. `used`: its one reminder was sent. `muted`: the member turned email for Interviews off (AIV-P2-182).
 */
export type ReminderResult =
  { ok: true } | { ok: false; error: 'late' | 'changed' | 'running' | 'used' | 'muted' | 'failed' };

/** "Remind me at 17:00" on the member's own scorecard that is due. */
export type ReminderView = {
  /** Whether a reminder is offered at all now: email is on and it is before 17:00. */
  offered: boolean;
  /** By interview id, for those a reminder was asked for, in this visit or before. */
  states: Record<string, ReminderState>;
  pendingId: string | null;
  /** The one just set by a press in this visit: its text takes the focus the button had. */
  askedId: string | null;
  error: { interviewId: string; reason: Extract<ReminderResult, { ok: false }>['error'] } | null;
  onRemind: (interviewId: string) => void;
};
