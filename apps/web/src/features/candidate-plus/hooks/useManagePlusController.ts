import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { ManagePlusModel, ManageResult } from '../domain/plan.ts';
import { cancelPlus, resumePlus } from '../services/managePlus.ts';

/** Cancel and resume Plus (AIV-P4-006): after either, the page reads the plan again. */
export function useManagePlusController(services = { cancelPlus, resumePlus }): ManagePlusModel {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, run] = usePending();
  const [failed, setFailed] = useState<ManagePlusModel['failed']>(null);
  const change = (what: 'cancel' | 'resume', work: () => Promise<ManageResult>) =>
    run(async () => {
      setFailed(null);
      if ((await work().catch(() => 'failed' as const)) === 'failed') return setFailed(what);
      setOpen(false);
      router.refresh();
    });
  return {
    open,
    pending,
    failed,
    onOpenChange(next) {
      if (pending) return;
      setFailed(null);
      setOpen(next);
    },
    onCancel: () => void change('cancel', services.cancelPlus),
    onResume: () => void change('resume', services.resumePlus),
  };
}
