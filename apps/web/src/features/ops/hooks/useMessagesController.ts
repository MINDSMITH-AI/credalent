import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import {
  messagesHref,
  type MessageError,
  type MessageFilter,
  type MessageRowView,
  type MessagesActions,
} from '../domain/messages.ts';
import { endSentMessage } from '../services/messages.ts';

export function useMessagesController(base?: string): MessagesActions {
  const router = useRouter();
  const [ending, setEnding] = useState<MessageRowView | null>(null);
  const [error, setError] = useState<MessageError | null>(null);
  const [busy, run] = usePending();
  return {
    ending,
    error,
    busy,
    onFilterChange: (filter: string) => router.replace(messagesHref(filter as MessageFilter, 1, base) as Route),
    onEnd(row: MessageRowView) {
      setError(null);
      setEnding(row);
    },
    onCancelEnd: () => setEnding(null),
    onConfirmEnd: () =>
      run(async () => {
        if (!ending) return;
        const result = await endSentMessage(ending.id).catch(() => ({ error: 'failed' as const }));
        setEnding(null);
        if (result.error) setError(result.error);
      }),
  };
}
