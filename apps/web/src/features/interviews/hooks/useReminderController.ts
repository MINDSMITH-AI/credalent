import { useTimeZone } from '@credalent/i18n/react';
import { useRef, useState } from 'react';
import { reminderTime, type ReminderState, type ReminderView } from '../domain/reminder.ts';
import { remindAboutScorecard } from '../services/scorecardReminder.ts';

/** "Remind me at 17:00" (AIV-P1-312): `now` is the page's clock, so the button goes at 17:00 without a reload. */
export function useReminderController(
  { canInvite, reminded }: { canInvite: boolean; reminded: Record<string, ReminderState> },
  now: Date,
  services = { remindAboutScorecard },
): ReminderView {
  const timeZone = useTimeZone();
  const [asked, setAsked] = useState<Record<string, ReminderState>>({});
  const [pendingId, setPending] = useState<string | null>(null);
  const [askedId, setAskedId] = useState<string | null>(null);
  // A ref, not state: two presses in one tick both see the state from before.
  const busy = useRef(false);
  const [error, setError] = useState<ReminderView['error']>(null);
  return {
    offered: canInvite && reminderTime(now, timeZone) !== null,
    states: { ...asked, ...reminded },
    pendingId,
    askedId,
    error,
    onRemind(interviewId) {
      if (busy.current) return;
      busy.current = true;
      setPending(interviewId);
      setError(null);
      void services
        .remindAboutScorecard({ interviewId })
        .catch(() => ({ ok: false, error: 'failed' }) as const)
        .then((result) => {
          busy.current = false;
          if (result.ok) setAskedId(interviewId);
          if (result.ok) setAsked((before) => ({ ...before, [interviewId]: 'set' }));
          else setError({ interviewId, reason: result.error });
          setPending(null);
        });
    },
  };
}
