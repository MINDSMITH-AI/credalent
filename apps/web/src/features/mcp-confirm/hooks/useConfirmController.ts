import { useActionState, useEffect, useRef, useState } from 'react';
import { saveFailure, type SaveFailure } from '@/features/shell/domain/saveFailure.ts';
import type { ConfirmView } from '../domain/confirm.ts';
import { confirmChange } from '../services/confirmChange.ts';

/** The page's one click: what it shows now, "Confirm", and why a click got no answer (the change can be tried again). */
export function useConfirmController(id: string, loaded: ConfirmView) {
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [view, confirm, pending] = useActionState(async (shown: ConfirmView) => {
    // A second click queued behind the first never replaces "Sent" with "expired".
    if (shown.status !== 'ready') return shown;
    setFailure(null);
    try {
      return await confirmChange(id);
    } catch (error) {
      setFailure(saveFailure(error));
      return shown;
    }
  }, loaded);
  // The button goes once it is used: focus moves to the outcome instead of being lost.
  const message = useRef<HTMLOutputElement>(null);
  const answered = view !== loaded;
  useEffect(() => {
    if (answered) message.current?.focus();
  }, [answered]);
  return { view, confirm, pending, failure, message };
}
