import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { DeletionRow, DeletionStatus, DeletionStatusView } from '../domain/privacy.ts';
import { markDeletion } from '../services/markDeletion.ts';

/** One request's status change (AIV-P1-404): the new status and the reason, sent only on Confirm. */
export function useDeletionStatusController(row: Pick<DeletionRow, 'workspaceId' | 'requestId'>): DeletionStatusView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<DeletionStatus>('done');
  const [reason, setReason] = useState('');
  return {
    open,
    onOpenChange: setOpen,
    status,
    onStatusChange: setStatus,
    reason,
    onReasonChange: setReason,
    canConfirm: reason.trim().length > 0,
    onConfirm: async () => {
      await markDeletion({ workspaceId: row.workspaceId, requestId: row.requestId, status, reason });
      setOpen(false);
      setReason('');
      router.refresh();
    },
  };
}
