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

/** `late`: it is 17:00 or past. `changed`: the scorecard is not due, or no longer. */
export type ReminderResult = { ok: true } | { ok: false; error: 'late' | 'changed' | 'failed' };
