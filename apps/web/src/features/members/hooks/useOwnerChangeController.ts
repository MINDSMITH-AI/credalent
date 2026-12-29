import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { OwnerChangeNotice } from '../domain/members.ts';
import { stopOwnerChange } from '../services/memberActions.ts';

/**
 * "Stop this change" (AIV-P2-205) for the owner whom Credalent's operators agreed to replace. The server action is the
 * control and reads the page again, after which no change is left to show: `stopped` keeps the confirmation on screen.
 */
export function useOwnerChangeController(change: OwnerChangeNotice | null, stop = stopOwnerChange) {
  const [stopped, setStopped] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, run] = usePending();
  return {
    change,
    stopped,
    failed,
    pending,
    onStop: () =>
      void run(async () => {
        const { ok } = await stop().catch(() => ({ ok: false }));
        setFailed(!ok);
        if (ok) setStopped(true);
      }),
  };
}
