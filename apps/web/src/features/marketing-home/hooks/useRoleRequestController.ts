import { useState, type FormEvent } from 'react';
import { usePending } from '@/features/pending';
import type { RoleRequestResult } from '../domain/roleRequest.ts';
import * as actions from '../services/requestRoleFamily.ts';

/**
 * "Tell us the role you need" (AIV-P5-014): the dialog's open state and one send per press. The fields stay as typed
 * after a refused send (no form reset); reopening the dialog starts a new request. Not `useActionState`: its result
 * cannot be cleared when the dialog reopens, and a form action resets the fields.
 */
export function useRoleRequestController(services: Pick<typeof actions, 'requestRoleFamily'> = actions) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<RoleRequestResult | null>(null);
  const [pending, run] = usePending();
  async function send(form: HTMLFormElement) {
    await run(async () => {
      setResult(
        await services
          .requestRoleFamily(Object.fromEntries(new FormData(form)))
          .catch((): RoleRequestResult => ({ status: 'failed' })),
      );
    });
  }
  return {
    open,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      if (next) setResult(null);
    },
    result,
    pending,
    onSubmit: (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void send(event.currentTarget);
    },
  };
}
