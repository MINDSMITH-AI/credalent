import { useState, useTransition } from 'react';
import type { ReplyMode, ReplyView, SupportFailure } from '../domain/support.ts';
import { saveNote, sendReply } from '../services/support.ts';

/**
 * The reply box of one request. The message key changes only when the text does, so a send pressed twice, or retried
 * after a lost answer, stores one message; a refused send keeps the text.
 */
export function useReplyController(requestId: string): ReplyView {
  const [mode, setMode] = useState<ReplyMode>('reply');
  const [draft, setDraft] = useState({ text: '', key: '' });
  const [error, setError] = useState<SupportFailure | null>(null);
  const [answersOpen, setAnswersOpen] = useState(false);
  const [pending, start] = useTransition();
  const write = (text: string) => {
    setDraft({ text, key: crypto.randomUUID() });
    setError(null);
  };
  const send = (work: (message: { key: string; text: string }) => Promise<{ error?: SupportFailure }>) =>
    start(async () => {
      if (!draft.text.trim()) return setError('invalid_input');
      try {
        const result = await work(draft);
        if (result.error) setError(result.error);
        else setDraft({ text: '', key: '' });
      } catch {
        setError('failed');
      }
    });
  return {
    mode,
    text: draft.text,
    error,
    pending,
    answersOpen,
    onAnswersOpenChange: setAnswersOpen,
    onModeChange: (next: string) => {
      setMode(next as ReplyMode);
      // A note and a reply are two messages, even with the same words.
      write(draft.text);
    },
    onTextChange: write,
    /** Fills the box, after anything already typed; sends nothing. */
    onPickAnswer: (answer: string) => {
      write(draft.text.trim() ? `${draft.text.trimEnd()}\n\n${answer}` : answer);
      setAnswersOpen(false);
    },
    onSend: (solve: boolean) => send((message) => sendReply(requestId, { ...message, solve })),
    onNote: () => send((message) => saveNote(requestId, message)),
  };
}
