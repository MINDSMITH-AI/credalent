import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { DeleteAccountModel } from '../domain/deleteAccount.ts';
import { deleteMyAccountAndData } from '../services/deleteAccount.ts';

/** The delete dialog (AIV-P3-014): one try at a time; on success the action redirects, signed out. */
export function useDeleteAccountController(services = { deleteMyAccountAndData }): DeleteAccountModel {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [pending, run] = usePending();
  const [error, setError] = useState<DeleteAccountModel['error']>(null);
  return {
    open,
    email,
    pending,
    error,
    onOpenChange(next) {
      if (pending) return;
      setOpen(next);
      setEmail('');
      setError(null);
    },
    onEmail: setEmail,
    async onSubmit() {
      await run(async () => {
        setError(null);
        // A redirect rejects nothing here: Next navigates and this component goes with the page.
        setError(await services.deleteMyAccountAndData({ email }).catch(() => 'failed' as const));
      });
    },
  };
}
