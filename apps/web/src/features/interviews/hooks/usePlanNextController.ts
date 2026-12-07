import { useState, useTransition } from 'react';
import type { PlanNextOutcome, PlanNextView } from '../domain/interviews.ts';
import { planNextRound } from '../services/planNextRound.ts';

/**
 * "Plan the next round" (AIV-P2-096): the action plans it, and its revalidatePath returns the list with the new
 * interview (AIV-P1-171).
 */
export function usePlanNextController(): PlanNextView {
  const [pending, start] = useTransition();
  const [last, setLast] = useState<{ outcome: PlanNextOutcome | null; interviewId: string | null }>({
    outcome: null,
    interviewId: null,
  });
  return {
    pending,
    ...last,
    onPlan: (interviewId) =>
      start(async () => {
        setLast({ outcome: await planNextRound(interviewId), interviewId });
      }),
  };
}
