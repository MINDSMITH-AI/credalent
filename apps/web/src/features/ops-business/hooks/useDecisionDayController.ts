import { useState } from 'react';
import { usePending } from '@/features/pending';
import { decisionDaySchema, type DecisionDayView } from '../domain/decisionDay.ts';
import { setDecisionDay } from '../services/setDecisionDay.ts';

/** The decision day form: nothing is sent until Confirm; a refusal rejects, so the preview says nothing changed. */
export function useDecisionDayController(current: string | null): DecisionDayView {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState('');
  const [reason, setReason] = useState('');
  const [done, setDone] = useState(false);
  const [, run] = usePending();
  return {
    current,
    open,
    onOpenChange: (next) => {
      setOpen(next);
      if (next) {
        setDay(current ?? '');
        setReason('');
        setDone(false);
      }
    },
    day,
    onDayChange: setDay,
    reason,
    onReasonChange: setReason,
    canConfirm: day !== current && decisionDaySchema.safeParse({ day, reason }).success,
    onConfirm: async () => {
      await run(async () => {
        await setDecisionDay({ day, reason });
        setOpen(false);
        setDone(true);
      });
    },
    done,
  };
}
