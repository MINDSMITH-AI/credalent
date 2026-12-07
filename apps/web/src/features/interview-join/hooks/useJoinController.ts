import { useRef, useState } from 'react';
import type { ConfirmResult, JoinModel, JoinView } from '../domain/joinInterview.ts';
import * as actions from '../services/confirmGuidelines.ts';

/** The candidate's interview page (AIV-P1-199): ticking the guidelines is the one thing it writes, once. */
export function useJoinController(
  token: string,
  initial: JoinView,
  services: Pick<typeof actions, 'confirmGuidelines'> = actions,
): JoinModel {
  const [page, setPage] = useState(initial);
  const [result, setResult] = useState<ConfirmResult | null>(null);
  const [pending, setPending] = useState(false);
  // A ref, not state: two presses in one tick both see the state from before.
  const busy = useRef(false);
  async function read() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    const outcome = await services
      .confirmGuidelines({ token, version: page.wording })
      .catch(() => ({ status: 'failed' }) as const);
    if (outcome.status === 'read') setPage(outcome.page);
    setResult(outcome);
    setPending(false);
    busy.current = false;
  }
  return { page, onRead: () => void read(), pending, result };
}
