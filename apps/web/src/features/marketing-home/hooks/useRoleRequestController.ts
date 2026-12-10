import { useRef, useState, type FormEvent } from 'react';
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
  const [pending, setPending] = useState(false);
  // A ref, not state: two presses in one tick both see the state from before.
  const busy = useRef(false);
  async function send(form: HTMLFormElement) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setResult(
      await services
        .requestRoleFamily(Object.fromEntries(new FormData(form)))
        .catch((): RoleRequestResult => ({ status: 'failed' })),
    );
    setPending(false);
    busy.current = false;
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
