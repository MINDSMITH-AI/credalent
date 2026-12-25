import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { ConfirmResult, JoinModel, JoinView } from '../domain/joinInterview.ts';
import { confirmGuidelines } from '../services/confirmGuidelines.ts';

/** The candidate's interview page (AIV-P1-199): ticking the guidelines is the one thing it writes, once. */
export function useJoinController(token: string, initial: JoinView): JoinModel {
  const [page, setPage] = useState(initial);
  const [result, setResult] = useState<ConfirmResult | null>(null);
  const [pending, run] = usePending();
  async function read() {
    if (page.read) return;
    await run(async () => {
      const outcome = await confirmGuidelines({ token, version: page.wording }).catch(
        () => ({ status: 'failed' }) as const,
      );
      if (outcome.status === 'read') setPage(outcome.page);
      setResult(outcome);
    });
  }
  return { page, onRead: () => void read(), pending, result };
}
