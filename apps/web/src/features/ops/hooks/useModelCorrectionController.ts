import { MODEL_REASON_MIN, type ModelChange, type ModelChangeRefusal } from '@credalent/ops';
import { useState } from 'react';
import type { ModelCorrectionView } from '../domain/modelChanges.ts';
import { correctModelChangeEntry } from '../services/modelChanges.ts';

/** "Correct" on one entry of the model change log (AIV-P5-073): a new sentence and why, on the preview card. */
export function useModelCorrectionController({ id, sentence: current }: ModelChange): ModelCorrectionView {
  const [open, setOpen] = useState(false);
  const [sentence, setSentence] = useState(current);
  const [reason, setReason] = useState('');
  const [refusal, setRefused] = useState<{ code: ModelChangeRefusal; reason: boolean } | null>(null);
  const [done, setDone] = useState(false);
  return {
    open,
    sentence,
    reason,
    refused: refusal?.code ?? null,
    refusedReason: refusal?.reason ?? false,
    done,
    canCorrect: sentence.trim() !== '' && sentence.trim() !== current && reason.trim().length >= MODEL_REASON_MIN,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      if (!next) return;
      setSentence(current);
      setReason('');
      setRefused(null);
      setDone(false);
    },
    onSentenceChange: (next: string) => {
      setSentence(next);
      setRefused(null);
    },
    onReasonChange: (next: string) => {
      setReason(next);
      setRefused(null);
    },
    onConfirm: async () => {
      const result = await correctModelChangeEntry({ id, sentence, reason });
      if (result.refused) {
        setRefused({ code: result.refused, reason: result.about === 'reason' });
        return false;
      }
      setOpen(false);
      setDone(true);
      return true;
    },
  };
}
