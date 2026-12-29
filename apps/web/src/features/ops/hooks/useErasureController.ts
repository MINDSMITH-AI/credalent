import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ErasureStart, ErasureStartView } from '../domain/privacy.ts';

/** One request's erasure, approved (AIV-P5-086) or run again (AIV-P5-085) by `start`, sent only on Confirm. */
export function useErasureController(
  requestId: string,
  start: (requestId: string) => Promise<ErasureStart>,
): ErasureStartView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<ErasureStartView['problem']>(null);
  return {
    open,
    onOpenChange: (next) => {
      setOpen(next);
      // The row has changed under the card: show it once the message is read.
      if (problem === 'gone') router.refresh();
      setProblem(null);
    },
    problem,
    onConfirm: async () => {
      const result = await start(requestId);
      if (result !== 'gone') router.refresh();
      if (result !== 'started') {
        setProblem(result);
        return false;
      }
      setOpen(false);
    },
  };
}
