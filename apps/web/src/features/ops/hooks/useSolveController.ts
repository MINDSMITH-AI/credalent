import { useState } from 'react';
import type { SolveView } from '../domain/support.ts';
import { markSolved } from '../services/support.ts';

/** "Mark as solved" on the preview-confirm card: nothing changes until Confirm. */
export function useSolveController(requestId: string): SolveView {
  const [open, setOpen] = useState(false);
  return {
    open,
    onOpenChange: setOpen,
    onConfirm: async () => {
      const result = await markSolved(requestId);
      // A rejection keeps the card open and says nothing changed.
      if (result.error) throw new Error(result.error);
      setOpen(false);
    },
  };
}
