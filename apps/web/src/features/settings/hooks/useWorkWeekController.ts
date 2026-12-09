import { useState } from 'react';
import { workWeekChangeSchema, type WorkWeek, type WorkWeekView } from '../domain/workWeek.ts';
import * as actions from '../services/setWorkWeek.ts';

/**
 * The "Work week" row (AIV-P1-354): a week and a required reason, then Confirm, the only thing that writes. A confirm
 * with no reason says so and writes nothing; a failed save keeps the reason so it can be tried again.
 */
export function useWorkWeekController(initial: WorkWeek, services = actions): WorkWeekView {
  const [saved, setSaved] = useState(initial);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState(false);

  return {
    saved,
    open,
    onOpenChange(next) {
      setOpen(next);
      setDraft(saved);
      setReasonError(false);
    },
    draft,
    onDraftChange: setDraft,
    reason,
    onReasonChange: setReason,
    reasonError,
    async onConfirm() {
      if (!workWeekChangeSchema.shape.reason.safeParse(reason).success) {
        setReasonError(true);
        return false;
      }
      // Rejecting shows the card's "nothing was changed" message and keeps the dialog open.
      setSaved(await services.setWorkWeek({ workWeek: draft, reason }));
      setOpen(false);
      setReason('');
      return true;
    },
  };
}
