import { useState } from 'react';
import { usePending } from '@/features/pending';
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
  const [pending, run] = usePending();
  async function book() {
    setMissing(!chosen);
    if (!chosen) return;
    await run(async () => {
      const outcome = await services.pickTime({ token, at: chosen }).catch(() => ({ status: 'failed' }) as const);
      if (outcome.status === 'taken') {
        setPage(outcome.page);
        setChosen('');
      }
      setResult(outcome);
    });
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
