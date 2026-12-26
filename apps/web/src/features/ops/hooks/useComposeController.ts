import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { targetsFor } from '@credalent/notifications';
import { usePending } from '@/features/pending';
import {
  audienceCount,
  toInput,
  type ComposeFacts,
  type ComposeForm,
  type MessageError,
  type ComposeView,
} from '../domain/messages.ts';
import { saveMessage, sendMeATest } from '../services/messages.ts';

/** The write page: the draft, its count, the test and the confirmed send. A refusal keeps the draft. */
export function useComposeController(facts: ComposeFacts, initial: ComposeForm, editing: string | null): ComposeView {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<MessageError | null>(null);
  const [tested, setTested] = useState(false);
  const [busy, run] = usePending();
  const count = audienceCount(facts, form);
  const complete =
    !!(form.title.trim() && form.body.trim() && form.button.trim()) &&
    (form.when === 'now' || !!(form.day && form.time));

  return {
    form,
    count,
    complete,
    busy,
    error,
    tested,
    confirming,
    onChange(change: Partial<ComposeForm>) {
      setError(null);
      setTested(false);
      setForm((old) => {
        const next = { ...old, ...change };
        // A page one of the chosen roles cannot open is not offered, so it is not kept.
        return targetsFor(next.roles).includes(next.target) ? next : { ...next, target: 'notifications' };
      });
    },
    onTest: () =>
      void run(async () => {
        setError(null);
        setTested(false);
        const result = await sendMeATest(toInput(form)).catch(() => ({ error: 'failed' as const }));
        if (result.error) setError(result.error);
        else setTested(true);
      }),
    onReview() {
      setError(null);
      setConfirming(true);
    },
    onCancel: () => setConfirming(false),
    onConfirm: () =>
      run(async () => {
        const result = await saveMessage(editing, toInput(form)).catch(() => ({ error: 'failed' as const }));
        setConfirming(false);
        if (result.error) setError(result.error);
        else router.push('/ops/notifications' as Route);
      }),
  };
}
