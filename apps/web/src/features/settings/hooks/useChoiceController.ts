import { useState } from 'react';
import { workWeekChangeSchema, type ChoiceView } from '../domain/choice.ts';

/**
 * A choice row (work week, AIV-P1-354; time zone, AIV-P1-353): a choice and a required reason, then Confirm, the only
 * thing that writes. A confirm with no reason says so and writes nothing; a failed save keeps the reason so it can be
 * tried again. `save` resolves to the choice now in force.
 */
export function useChoiceController<T extends string>(
  initial: T,
  save: (choice: T, reason: string) => Promise<T>,
): ChoiceView<T> {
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
      setSaved(await save(draft, reason));
      setOpen(false);
      setReason('');
      return true;
    },
  };
}
