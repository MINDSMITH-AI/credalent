import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { RequestController } from '../domain/help.ts';
import * as actions from '../services/actions.ts';

export type RequestServices = Omit<typeof actions, 'sendRequest' | 'followProblem'>;

/**
 * My request (AIV-P2-186): reply, "Is it solved?", close, rate and remove a text. One change at a time, so a second press
 * sends nothing; a reply keeps its key until it is sent, so a retry appears once, and a failed one keeps the text.
 */
export function useRequestController(requestId: string, services: RequestServices = actions): RequestController {
  const [reply, setReply] = useState('');
  const [replyKey, setReplyKey] = useState(() => crypto.randomUUID());
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState<'reply' | 'change' | null>(null);
  const [removing, setRemoving] = useState<{ messageId: string | null } | null>(null);
  const [pending, run] = usePending();

  const change = (work: () => Promise<unknown>, what: 'reply' | 'change' = 'change') =>
    run(async () => {
      setFailed(null);
      try {
        await work();
        return true;
      } catch {
        setFailed(what);
        return false;
      }
    });

  return {
    reply,
    onReplyChange(next: string) {
      setReply(next);
      setMissing(false);
    },
    missing,
    pending,
    failed,
    async onSend() {
      if (reply.trim() === '') return setMissing(true);
      const sent = await change(() => services.sendReply({ requestId, key: replyKey, text: reply }), 'reply');
      if (!sent) return;
      setReply('');
      setReplyKey(crypto.randomUUID());
    },
    onSolved: (solved) => void change(() => services.answerSolved({ requestId, solved })),
    onClose: () => void change(() => services.closeRequest({ requestId })),
    onRate: (rating) => void change(() => services.rateRequest({ requestId, rating })),
    removing,
    onRemoveOpen: (messageId) => setRemoving({ messageId }),
    onRemoveCancel: () => setRemoving(null),
    async onRemove() {
      if (!removing) return;
      await change(() => services.removeText({ requestId, messageId: removing.messageId }));
      setRemoving(null);
    },
  };
}
