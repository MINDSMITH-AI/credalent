import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { QUESTION_MAX, type AskResult, type QuestionError, type QuestionModel } from '../domain/notifications.ts';
import { askQuestion } from '../services/actions.ts';

/**
 * "Ask a question" (AIV-P2-194). One key per opened box, so "Send" pressed twice, or again after a failure, is one
 * question. "Cancel" keeps nothing.
 */
export function useQuestionController(services = { askQuestion }): QuestionModel {
  const router = useRouter();
  const [draft, setDraft] = useState<{ requestKey: string; text: string } | null>(null);
  const [pending, run] = usePending();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<QuestionError | null>(null);
  const [retryAt, setRetryAt] = useState<Date | null>(null);
  const reset = (next: typeof draft) => {
    setDraft(next);
    setError(null);
    setSent(false);
  };
  return {
    text: draft?.text ?? null,
    pending,
    sent,
    error,
    retryAt,
    onOpen: () => reset({ requestKey: crypto.randomUUID(), text: '' }),
    onCancel: () => reset(null),
    onChange: (text: string) => draft && setDraft({ ...draft, text }),
    async onSend() {
      if (!draft) return;
      const text = draft.text.trim();
      if (!text || text.length > QUESTION_MAX) return setError(text ? 'tooLong' : 'empty');
      await run(async () => {
        const result: AskResult = await services
          .askQuestion({ requestKey: draft.requestKey, text })
          .catch(() => ({ state: 'failed' }) as const);
        if (result.state === 'limited') {
          setRetryAt(result.retryAt);
          return setError('limited');
        }
        if (result.state === 'failed') return setError('failed');
        setDraft(null);
        setError(null);
        setSent(true);
        router.refresh();
      });
    },
  };
}
