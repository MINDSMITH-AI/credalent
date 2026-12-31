import { useState } from 'react';
import { recordHireSchema, type HireView, type PackPage } from '../domain/pack.ts';
import * as actions from '../services/recordHire.ts';

/**
 * "Record hire" on a decided pack (AIV-P2-032): the recruiter opens the preview for one advanced member, gives the
 * required reason and confirms; confirm is the only thing that writes. A refused or failed record keeps the preview and
 * the reason; once recorded, the page is read again and shows who recorded the hire and when. Each preview's reason
 * starts from the editable `defaultReason` (AIV-P1-290); reopened for the same person it keeps what was typed.
 */
export function useRecordHireController(
  { packId }: Pick<PackPage, 'packId'>,
  defaultReason = '',
  services: Pick<typeof actions, 'recordHire'> = actions,
): HireView {
  const [choosing, setChoosing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [edited, setEdited] = useState(false);
  const [reasonChecked, setReasonChecked] = useState(false);
  const [error, setError] = useState<HireView['error']>(null);
  const [last, setLast] = useState<string | null>(null);
  const reasonValid = recordHireSchema.shape.reason.safeParse(reason).success;

  return {
    choosing,
    onOpen(candidateId) {
      setChoosing(candidateId);
      setReasonChecked(false);
      // A click outside closes the dialog, so what was typed for the same person is kept (AIV-P1-787).
      if (candidateId !== last) {
        setReason(defaultReason);
        setEdited(false);
      }
      setLast(candidateId);
      setError(null);
    },
    onCancel: () => setChoosing(null),
    reason,
    onReasonChange(next) {
      setReason(next);
      setEdited(true);
    },
    onReasonBlur: () => setReasonChecked((now) => now || edited),
    reasonError: reasonChecked && !reasonValid,
    error,
    async onConfirm() {
      if (!choosing) return false;
      if (!reasonValid) {
        setReasonChecked(true);
        return false;
      }
      const result = await services.recordHire({ packId, candidateId: choosing, reason });
      if (!result.ok) {
        setError(result.error === 'recorded' ? 'recorded' : 'failed');
        // Rejecting shows the card's "Nothing was recorded" message and keeps the preview open.
        throw new Error(result.error);
      }
      setChoosing(null);
      // No router.refresh(): the action's revalidatePath returns the new page, and a refresh beside it would read it twice
      // (AIV-P1-171, AIV-P1-734).
      return true;
    },
  };
}
