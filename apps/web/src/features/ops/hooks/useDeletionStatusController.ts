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
  const [refused, setRefused] = useState(false);
  return {
    open,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      setRefused(false);
    },
    refused,
    status,
    onStatusChange: (next: DeletionStatus) => {
      setStatus(next);
      setRefused(false);
    },
    reason,
    onReasonChange: setReason,
    canConfirm: reason.trim().length > 0,
    onConfirm: async () => {
      const result = await markDeletion({ workspaceId: row.workspaceId, requestId: row.requestId, status, reason });
      if (result === 'erasing') {
        setRefused(true);
        return false;
      }
      setOpen(false);
      setReason('');
      router.refresh();
    },
  };
}
