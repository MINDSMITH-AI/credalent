import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { CloseCorrectionView, DataRequestStartView } from '../domain/privacy.ts';
import { closeCorrection } from '../services/dataRequest.ts';

/** One export or correct request's next step (AIV-P5-061), done by `start`, sent only on Confirm. */
export function useDataRequestController(
  requestId: string,
  start: (requestId: string) => Promise<string>,
): DataRequestStartView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  return {
    open,
    onOpenChange: (next) => {
      setOpen(next);
      // The row has changed under the card: show it once the message is read.
      if (gone) router.refresh();
      setGone(false);
    },
    gone,
    onConfirm: async () => {
      if ((await start(requestId)) === 'gone') {
        setGone(true);
        return false;
      }
      router.refresh();
      setOpen(false);
    },
  };
}

/** "Close request" on a correction (AIV-P5-061): the reason, sent only on Confirm. */
export function useCloseCorrectionController(requestId: string): CloseCorrectionView {
  const [reason, onReasonChange] = useState('');
  const view = useDataRequestController(requestId, (id) => closeCorrection({ requestId: id, reason }));
  return { ...view, reason, onReasonChange };
}
