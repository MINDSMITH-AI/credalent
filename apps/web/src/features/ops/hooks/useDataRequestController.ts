import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { DataRequestStartView } from '../domain/privacy.ts';

/** One export or correct request's next step (AIV-P5-061), done by `start`, sent only on Confirm. */
export function useDataRequestController(
  requestId: string,
  start: (requestId: string) => Promise<'started' | 'gone'>,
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
