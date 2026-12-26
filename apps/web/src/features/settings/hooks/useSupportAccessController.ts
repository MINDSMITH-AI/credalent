import { useState } from 'react';
import type { AccessStep, AccessStepController } from '../domain/supportAccess.ts';
import { approveSupportAccess, endSupportAccess, refuseSupportAccess } from '../services/supportAccess.ts';

const send = { approve: approveSupportAccess, refuse: refuseSupportAccess, end: endSupportAccess };

/** Each answer on its preview-confirm card: nothing changes until Confirm. */
export function useSupportAccessController(id: string, hours: number): AccessStepController {
  const [open, setOpen] = useState<AccessStep | null>(null);
  const [wouldEnd, setWouldEnd] = useState(() => new Date(0));
  return {
    open,
    wouldEnd,
    onOpenChange: (step) => {
      // When the preview opens, not when the page loaded, which may be hours old.
      if (step === 'approve') setWouldEnd(new Date(Date.now() + hours * 3_600_000));
      setOpen(step);
    },
    onConfirm: async (step) => {
      const result = await send[step]({ id });
      if (result.error) throw new Error(result.error);
      setOpen(null);
    },
  };
}
