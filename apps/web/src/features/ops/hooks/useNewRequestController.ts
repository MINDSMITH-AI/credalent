import { useState, useTransition } from 'react';
import type { CustomerRequest, NewRequestView, SupportFailure } from '../domain/support.ts';
import { createCustomerRequest, listCustomerWorkspaces } from '../services/support.ts';

const empty = (): CustomerRequest => ({
  // Made once per form, so "Save" pressed twice is one request.
  requestKey: crypto.randomUUID(),
  workspaceId: '',
  memberEmail: '',
  subject: 'broken',
  stuck: 'slow',
  title: '',
  text: '',
});

/** "New request for a customer": the workspaces are read when the dialog opens. */
export function useNewRequestController(): NewRequestView & { saved: boolean } {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CustomerRequest | null>(null);
  const [workspaces, setWorkspaces] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState<SupportFailure | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const load = () =>
    start(async () => {
      try {
        setWorkspaces(await listCustomerWorkspaces());
      } catch {
        setError('failed');
      }
    });
  return {
    open,
    form,
    workspaces,
    error,
    saved,
    pending,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      if (!next) return;
      setForm((was) => was ?? empty());
      setError(null);
      setSaved(false);
      load();
    },
    onChange: (patch: Partial<CustomerRequest>) => setForm((was) => was && { ...was, ...patch }),
    onSubmit: () =>
      start(async () => {
        if (!form) return;
        try {
          const result = await createCustomerRequest(form);
          if (result.error) return setError(result.error);
          setForm(null);
          setOpen(false);
          setSaved(true);
        } catch {
          setError('failed');
        }
      }),
  };
}
