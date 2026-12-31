import { useState } from 'react';
import { decisionReasonSchema, type FinalDecision, type HoldView, type PackPage } from '../domain/pack.ts';
import * as actions from '../services/decideHold.ts';

/**
 * The final decision on a held candidate (AIV-P1-515): open the preview, choose, give the reason, confirm; confirm is
 * the only thing that writes. A refused or failed change keeps the preview; once changed, the page is read again.
 */
export function useDecideHoldController(
  { packId }: Pick<PackPage, 'packId'>,
  services: Pick<typeof actions, 'decideHold'> = actions,
): HoldView {
  const [choosing, setChoosing] = useState<string | null>(null);
  const [choice, setChoice] = useState<FinalDecision | null>(null);
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<HoldView['error']>(null);
  const [last, setLast] = useState<string | null>(null);
  const reasonValid = decisionReasonSchema.safeParse(reason).success;

  return {
    choosing,
    onOpen(candidateId) {
      setChoosing(candidateId);
      // A click outside closes the dialog, so the choice and reason for the same person are kept (AIV-P1-787).
      if (candidateId !== last) {
        setChoice(null);
        setReason('');
      }
      setLast(candidateId);
      setChecked(false);
      setError(null);
    },
    onCancel: () => setChoosing(null),
    choice,
    onChoose: setChoice,
    reason,
    onReasonChange: setReason,
    missing: { choice: checked && !choice, reason: checked && !reasonValid },
    error,
    async onConfirm() {
      if (!choosing) return false;
      if (!choice || !reasonValid) {
        setChecked(true);
        return false;
      }
      const result = await services.decideHold({ packId, candidateId: choosing, decision: choice, reason });
      if (!result.ok) {
        setError(result.error === 'invalid' ? 'failed' : result.error);
        throw new Error(result.error);
      }
      setChoosing(null);
      // No router.refresh(): the action's revalidatePath returns the new page, and a refresh beside it would read it twice
      // (AIV-P1-171, AIV-P1-734).
      return true;
    },
  };
}
