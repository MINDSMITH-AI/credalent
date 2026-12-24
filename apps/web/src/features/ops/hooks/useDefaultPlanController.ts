import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { reasonReady, type DefaultPlanView, type PlanErrorCode } from '../domain/plans.ts';
import { setDefaultPlan } from '../services/plans.ts';

/** "Make default" or "Remove default" for one plan on sale (AIV-P5-042): nothing is sent until Confirm, with a reason. */
export function useDefaultPlanController(
  plan: { planId: string; name: string; isDefault: boolean; current: string | null },
  onDone: (name: string, isDefault: boolean) => void,
): DefaultPlanView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<PlanErrorCode | null>(null);
  return {
    name: plan.name,
    isDefault: plan.isDefault,
    current: plan.current,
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
      const result = await setDefaultPlan({ planId: plan.planId, isDefault: !plan.isDefault, reason });
      if (!result.ok) {
        setFailure(result.error);
        throw new Error(result.error);
      }
      setOpen(false);
      onDone(plan.name, !plan.isDefault);
      router.refresh();
    },
    failure,
  };
}
