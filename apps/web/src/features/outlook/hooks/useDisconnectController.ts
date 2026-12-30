import { useState } from 'react';

/** The disconnect preview (AIV-P2-173): nothing is deleted until it is confirmed. */
export function useDisconnectController(disconnect: () => Promise<void>) {
  const [open, setOpen] = useState(false);
  return {
    open,
    onOpenChange: setOpen,
    async onConfirm() {
      await disconnect();
      setOpen(false);
    },
  };
}
