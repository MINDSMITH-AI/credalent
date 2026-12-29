import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ClosedAs, CloseDeletionView, DeletionRow } from '../domain/privacy.ts';
import { closeDeletion } from '../services/markDeletion.ts';

/** Closing one request without an erasure (AIV-P5-086): how it ended and the reason, sent only on Confirm. */
export function useCloseDeletionController(row: Pick<DeletionRow, 'workspaceId' | 'requestId'>): CloseDeletionView {
  const router = useRouter();
  const [open, onOpenChange] = useState(false);
  const [as, onAsChange] = useState<ClosedAs | ''>('');
  const [reason, onReasonChange] = useState('');
  return {
    open,
    onOpenChange,
    as,
    onAsChange,
    reason,
    onReasonChange,
    canConfirm: as !== '' && reason.trim().length > 0,
    onConfirm: async () => {
      if (!as) return;
      await closeDeletion({ workspaceId: row.workspaceId, requestId: row.requestId, as, reason });
      onOpenChange(false);
      router.refresh();
    },
  };
}
