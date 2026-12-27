import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { AskOffer, AskResult } from '../domain/join.ts';
import { askToJoin } from '../services/askToJoin.ts';

/** "Ask to join" on the no-workspace page (AIV-P2-218): one ask at a time; the page read again says it is waiting. */
export function useAskToJoinController(offers: AskOffer[]) {
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<AskResult['error']>(null);
  const [pending, run] = usePending();
  return {
    offers,
    asking: pending ? asking : null,
    pending,
    error,
    onAsk: (workspaceId: string) =>
      void run(async () => {
        setError(null);
        setAsking(workspaceId);
        // A lost connection rejects: it reads as any other failure, and the button is ready again.
        setError((await askToJoin({ workspaceId }).catch((): AskResult => ({ error: 'failed' }))).error);
      }),
  };
}
