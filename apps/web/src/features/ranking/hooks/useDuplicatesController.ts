import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  mergeSchema,
  undoMergeSchema,
  type DuplicateDialog,
  type DuplicatesView,
  type RowDuplicates,
} from '../domain/duplicates.ts';
import * as actions from '../services/mergeDuplicates.ts';

/**
 * The ranking rows' duplicate actions (AIV-P1-018): one merge or undo preview open at a time, its reason, and Confirm,
 * the only thing that writes. A merge folds the row into the earlier record whose preview is open (AIV-P1-474). A
 * failed save keeps the dialog and reason so the person can try again.
 */
export function useDuplicatesController(
  jobId: string,
  services: Pick<typeof actions, 'mergeDuplicate' | 'undoMerge'> = actions,
): DuplicatesView {
  const router = useRouter();
  const [dialog, setDialog] = useState<DuplicateDialog>(null);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<'merged' | 'undone' | null>(null);
  const [askAdmin, setAskAdmin] = useState(false);

  const input = (dup: RowDuplicates, kind: 'merge' | 'undo') =>
    kind === 'merge'
      ? { jobId, survivorId: dialog?.survivorId, mergedId: dup.personId, reason }
      : { mergeId: dup.undo?.mergeId, reason };

  return {
    isOpen: (rowId: string, kind: 'merge' | 'undo', survivorId?: string) =>
      dialog?.rowId === rowId && dialog.kind === kind && dialog.survivorId === survivorId,
    onOpenChange: (rowId: string, kind: 'merge' | 'undo', open: boolean, survivorId?: string) => {
      setDialog(open ? { rowId, kind, survivorId } : null);
      if (open) {
        setReason('');
        setDone(null);
        setAskAdmin(false);
      }
    },
    reason,
    onReasonChange: setReason,
    canConfirm: (dup: RowDuplicates, kind: 'merge' | 'undo') =>
      (kind === 'merge' ? mergeSchema : undoMergeSchema).safeParse(input(dup, kind)).success,
    done,
    askAdmin,
    async onConfirm(dup: RowDuplicates, kind: 'merge' | 'undo') {
      const result = await (kind === 'merge' ? services.mergeDuplicate : services.undoMerge)(input(dup, kind));
      setAskAdmin(!result.ok && result.error === 'askAdmin');
      // Rejecting shows the card's "Nothing was changed" message and keeps the dialog open.
      if (!result.ok) throw new Error(result.error);
      setDialog(null);
      setReason('');
      setDone(kind === 'merge' ? 'merged' : 'undone');
      router.refresh();
    },
  };
}
