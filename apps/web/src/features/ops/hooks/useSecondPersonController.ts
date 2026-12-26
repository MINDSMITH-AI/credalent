import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { SecondPersonView, WaitingRequest } from '../domain/secondPerson.ts';
import { agreeRequestAction, refuseRequestAction } from '../services/secondPerson.ts';

/**
 * The requests waiting for a second person on the console home (AIV-P2-200): the open preview and its decision. Nothing
 * is sent until Confirm; a refusal keeps the preview open with why nothing changed. The shared card ignores a second
 * press while the first is still sent.
 */
export function useSecondPersonController(requests: WaitingRequest[] | null): SecondPersonView {
  const router = useRouter();
  const [open, setOpen] = useState<SecondPersonView['open']>(null);
  const [error, setError] = useState<SecondPersonView['error']>(null);
  return {
    requests,
    onRetry: () => router.refresh(),
    open,
    onOpen: (request, decision) => {
      setError(null);
      setOpen({ request, decision });
    },
    onClose: () => setOpen(null),
    onConfirm: async () => {
      if (!open) return false;
      setError(null);
      const send = open.decision === 'agree' ? agreeRequestAction : refuseRequestAction;
      const result = await send({ requestId: open.request.id });
      if (!result.ok) {
        setError(result.error);
        // The list may have moved on (used, refused or expired): read it again behind the open preview.
        router.refresh();
        return false;
      }
      setOpen(null);
      router.refresh();
      return true;
    },
    error,
  };
}
