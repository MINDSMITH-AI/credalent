import { useState, useTransition } from 'react';
import type { ReplyMode, ReplyView, SupportFailure } from '../domain/support.ts';
import { saveNote, sendReply } from '../services/support.ts';
import { useFocusInvalid } from './useFocusInvalid.ts';

/**
 * The reply box of one request. The message key changes only when the text does, so a send pressed twice, or retried
 * after a lost answer, stores one message; a refused send keeps the text.
 */
export function useReplyController(requestId: string) {
  const [mode, setMode] = useState<ReplyMode>('reply');
  const [draft, setDraft] = useState({ text: '', key: '' });
  const [error, setError] = useState<SupportFailure | null>(null);
  const [answersOpen, setAnswersOpen] = useState(false);
  const [pending, start] = useTransition();
  const [missing, setMissing] = useState(false);
  const { formRef, focusInvalid } = useFocusInvalid();
  const write = (text: string) => {
    setDraft({ text, key: crypto.randomUUID() });
    setError(null);
    setMissing(false);
  };
  const send = (work: (message: { key: string; text: string }) => Promise<{ error?: SupportFailure }>) => {
    if (!draft.text.trim()) {
      setMissing(true);
      return focusInvalid();
    }
    start(async () => {
      try {
        const result = await work(draft);
        if (result.error) setError(result.error);
        else setDraft({ text: '', key: '' });
      } catch {
        setError('failed');
      }
    });
  };
  const view: ReplyView = {
    mode,
    text: draft.text,
    error,
    missing,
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
  return { ...view, formRef };
}
