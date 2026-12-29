import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { CorrectionView } from '../domain/corrections.ts';
import { markCorrectionDone } from '../services/corrections.ts';

/** One correction request's "Mark done" (AIV-P5-061), sent only on Confirm. */
export function useCorrectionController(requestId: string, services = { markCorrectionDone }): CorrectionView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [gone, setGone] = useState(false);
  return {
    open,
    note,
    gone,
    onNoteChange: setNote,
    onOpenChange: (next) => {
      setOpen(next);
      if (gone) router.refresh();
      setGone(false);
    },
    onConfirm: async () => {
      if ((await services.markCorrectionDone({ requestId, note })) === 'gone') {
        setGone(true);
        return false;
      }
      setOpen(false);
      setNote('');
    },
  };
}
