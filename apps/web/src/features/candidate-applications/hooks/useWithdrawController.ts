import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { WithdrawModel } from '../domain/withdraw.ts';
import { withdrawApplication } from '../services/withdraw.ts';

/** The withdraw dialog (AIV-P3-014): confirms, then reloads the list so the row reads "Withdrawn". */
export function useWithdrawController(services = { withdrawApplication }): WithdrawModel {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, run] = usePending();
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
      if (!openId) return;
      await run(async () => {
        const result = await services.withdrawApplication(openId).catch(() => 'failed' as const);
        if (result === 'failed') return setFailed(true);
        setOpenId(null);
        router.refresh();
      });
    },
  };
}
