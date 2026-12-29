import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { DeletionRow, DeletionStatusView, MarkedStatus } from '../domain/privacy.ts';
import { markDeletion } from '../services/markDeletion.ts';

/** One request's status change (AIV-P1-404): the new status and the reason, sent only on Confirm. */
export function useDeletionStatusController(row: Pick<DeletionRow, 'workspaceId' | 'requestId'>): DeletionStatusView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<MarkedStatus>('in_progress');
  const [reason, setReason] = useState('');
  const [refused, setRefused] = useState<DeletionStatusView['refused']>(null);
  return {
    open,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      setRefused(null);
    },
    refused,
    status,
    onStatusChange: (next: MarkedStatus) => {
      setStatus(next);
      setRefused(null);
    },
    reason,
    onReasonChange: setReason,
    canConfirm: reason.trim().length > 0,
    onConfirm: async () => {
      const result = await markDeletion({ workspaceId: row.workspaceId, requestId: row.requestId, status, reason });
      if (result !== 'marked') {
        setRefused(result);
        return false;
      }
      setOpen(false);
      setReason('');
      router.refresh();
    },
  };
}
