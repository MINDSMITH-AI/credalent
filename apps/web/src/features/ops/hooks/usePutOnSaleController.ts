import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { reasonReady, type PlanErrorCode, type PutOnSaleView } from '../domain/plans.ts';
import { putOnSale } from '../services/plans.ts';

/** "Put on sale" for one draft (AIV-P5-027): nothing is sent until Confirm, with a reason. */
export function usePutOnSaleController(planId: string, name: string): PutOnSaleView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<PlanErrorCode | null>(null);
  const [done, setDone] = useState<string | null>(null);
  return {
    name,
    open,
    onOpenChange: (next) => {
      setOpen(next);
      if (next) {
        setReason('');
        setFailure(null);
      }
    },
    reason,
    onReasonChange: setReason,
    canConfirm: reasonReady(reason),
    onConfirm: async () => {
      setFailure(null);
      const result = await putOnSale({ planId, reason });
      if (!result.ok) {
        // A refusal about the whole change: the card's failure line names it, which it only shows when this rejects.
        setFailure(result.error);
        throw new Error(result.error);
      }
      setOpen(false);
      setDone(name);
      router.refresh();
      return true;
    },
    failure,
    done,
  };
}
