import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { WithdrawModel } from '../domain/withdraw.ts';
import { withdrawApplication } from '../services/withdraw.ts';

/** The withdraw dialog (AIV-P3-014): confirms, then reloads the list so the row reads "Withdrawn". */
export function useWithdrawController(services = { withdrawApplication }): WithdrawModel {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  return {
    openId,
    pending,
    failed,
    onOpenChange(applicationId, open) {
      if (pending) return;
      setFailed(false);
      setOpenId(open ? applicationId : null);
    },
    async onConfirm() {
      if (!openId || pending) return;
      setPending(true);
      const result = await services.withdrawApplication(openId).catch(() => 'failed' as const);
      setPending(false);
      if (result === 'failed') return setFailed(true);
      setOpenId(null);
      router.refresh();
    },
  };
}
