import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import type { SecondPersonView, WaitingRequest } from '../domain/secondPerson.ts';
import {
  agreeRequestAction,
  previewRequestAction,
  refuseRequestAction,
  withdrawRequestAction,
} from '../services/secondPerson.ts';

const SEND = { agree: agreeRequestAction, refuse: refuseRequestAction, withdraw: withdrawRequestAction };

/**
 * The requests waiting for a second person on the console home (AIV-P2-200): the open preview and its decision. Nothing
 * is sent until Confirm; a refusal keeps the preview open with why nothing changed. The shared card ignores a second
 * press while the first is still sent.
 */
export function useSecondPersonController(requests: WaitingRequest[] | null): SecondPersonView {
  const router = useRouter();
  const [open, setOpen] = useState<SecondPersonView['open']>(null);
  const [error, setError] = useState<SecondPersonView['error']>(null);
  const [preview, setPreview] = useState<SecondPersonView['preview']>('loading');
  // The request whose preview is awaited: an answer for another one (opened, closed, then a second opened) is dropped,
  // so Agree is never enabled by a different request's changes.
  const awaited = useRef<string | null>(null);
  return {
    requests,
    onRetry: () => router.refresh(),
    open,
    preview,
    onOpen: (request, decision) => {
      setError(null);
      setOpen({ request, decision });
      // Taking back applies nothing, so there is nothing to read: the card names the change from the row.
      if (decision === 'withdraw') {
        awaited.current = null;
        setPreview({ changes: null, refused: false });
        return;
      }
      setPreview('loading');
      // What it would change is read when the preview opens, from the stored request and the live data.
      awaited.current = request.id;
      const show = (answer: SecondPersonView['preview']) => {
        if (awaited.current === request.id) setPreview(answer);
      };
      void previewRequestAction({ requestId: request.id }).then(show, () => show('failed'));
    },
    onClose: () => {
      awaited.current = null;
      setOpen(null);
    },
    onConfirm: async () => {
      if (!open) return false;
      setError(null);
      const result = await SEND[open.decision]({ requestId: open.request.id });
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
