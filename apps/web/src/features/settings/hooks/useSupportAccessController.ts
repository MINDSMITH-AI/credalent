import { useState } from 'react';
import type { AccessStep, AccessStepController } from '../domain/supportAccess.ts';
import { approveSupportAccess, endSupportAccess, refuseSupportAccess } from '../services/supportAccess.ts';

const send = { approve: approveSupportAccess, refuse: refuseSupportAccess, end: endSupportAccess };

/** Each answer on its preview-confirm card: nothing changes until Confirm. */
export function useSupportAccessController(id: string): AccessStepController {
  const [open, setOpen] = useState<AccessStep | null>(null);
  return {
    open,
    onOpenChange: setOpen,
    onConfirm: async (step) => {
      const result = await send[step]({ id });
      if (result.error) throw new Error(result.error);
      setOpen(null);
    },
  };
}
