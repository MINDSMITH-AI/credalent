import { useRef, useState } from 'react';
import type { PickModel, PickResult, PickView } from '../domain/pickTime.ts';
import * as actions from '../services/pickTime.ts';

/** The choose-a-time page (AIV-P1-312): choosing only marks a time; the button books it, once. */
export function usePickTimeController(
  token: string,
  initial: PickView,
  services: Pick<typeof actions, 'pickTime'> = actions,
): PickModel {
  const [page, setPage] = useState(initial);
  const [chosen, setChosen] = useState('');
  const [result, setResult] = useState<PickResult | null>(null);
  const [missing, setMissing] = useState(false);
  const [pending, setPending] = useState(false);
  // A ref, not state: two presses in one tick both see the state from before.
  const busy = useRef(false);
  async function book() {
    if (busy.current) return;
    setMissing(!chosen);
    if (!chosen) return;
    busy.current = true;
    setPending(true);
    const outcome = await services.pickTime({ token, at: chosen }).catch(() => ({ status: 'failed' }) as const);
    if (outcome.status === 'taken') {
      setPage(outcome.page);
      setChosen('');
    }
    setResult(outcome);
    setPending(false);
    busy.current = false;
  }
  return {
    page,
    chosen,
    onChoose: (at) => {
      setChosen(at);
      setMissing(false);
    },
    onBook: () => void book(),
    pending,
    result,
    missing,
  };
}
