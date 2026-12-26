import { useRef, useState } from 'react';
import type { InviteView } from '../domain/invitation.ts';
import { copyText } from '../services/clipboard.ts';
import * as actions from '../services/invite.ts';

/**
 * "Invite to this role" (AIV-P2-023) from a match: opening the preview writes and sends nothing; only its confirm does.
 */
export function useInviteController(
  jobId: string,
  services: Pick<typeof actions, 'previewInvite' | 'sendInvite'> = actions,
): InviteView {
  const [personId, setPersonId] = useState<string | null>(null);
  const [preview, setPreview] = useState<InviteView['preview']>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<InviteView['error']>(null);
  const [sent, setSent] = useState<InviteView['sent']>(null);
  const [copied, setCopied] = useState(false);
  // Cancelled or replaced while the preview was read: its answer is dropped.
  const asked = useRef(0);

  // A confirm still running keeps its preview: drafting again then would show a message that was not the one sent.
  const sending = useRef(false);

  const open = async (id: string) => {
    const mine = ++asked.current;
    setPersonId(id);
    setPreview(null);
    setError(null);
    setSent(null);
    setCopied(false);
    const result = await services.previewInvite({ personId: id, jobId });
    if (mine !== asked.current) return;
    if (!result.ok) return setError(result.error);
    setPreview(result);
    setMessage(result.message);
  };
  const close = () => {
    asked.current += 1;
    setPersonId(null);
    setPreview(null);
    setError(null);
  };

  return {
    preview,
    open: personId !== null,
    message,
    error,
    sent,
    copied,
    onOpen: open,
    onRetry: async () => {
      if (personId && !sending.current) await open(personId);
    },
    onMessageChange: setMessage,
    onCancel: close,
    onDone: () => setSent(null),
    async onSend() {
      // An empty message is not sent: the button is disabled, and the server refuses it too.
      if (!preview || !personId || !message.trim()) return false;
      setError(null);
      sending.current = true;
      const result = await services
        .sendInvite({
          personId,
          jobId,
          message,
          channel: preview.channel,
          invitationId: preview.invitationId,
        })
        .finally(() => (sending.current = false));
      if (!result.ok) {
        setError(result.error);
        // Rejecting keeps the preview open, with why.
        throw new Error(result.error);
      }
      close();
      setSent(result);
      return undefined;
    },
    async onCopy(text) {
      // A refused clipboard leaves "Copied." unsaid; both fields can still be selected by hand.
      await copyText(text).then(
        () => setCopied(true),
        () => setCopied(false),
      );
    },
  };
}
