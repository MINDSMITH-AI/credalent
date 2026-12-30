import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { sendTime, targetsFor } from '@credalent/notifications';
import { usePending } from '@/features/pending';
import {
  audienceCount,
  gulfFields,
  missingFields,
  toInput,
  type ComposeFacts,
  type ComposeForm,
  type MessageError,
  type ComposeView,
} from '../domain/messages.ts';
import { saveMessage, sendMeATest } from '../services/messages.ts';
import { useFocusInvalid } from './useFocusInvalid.ts';

/** The write page: the draft, its count, the test and the confirmed send. A refusal keeps the draft. */
export function useComposeController(facts: ComposeFacts, initial: ComposeForm, editing: string | null) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<MessageError | null>(null);
  const [tested, setTested] = useState(false);
  const [busy, run] = usePending();
  const count = audienceCount(facts, form);
  const [past, setPast] = useState<'day' | 'time'>('time');
  const { formRef, focusInvalid } = useFocusInvalid();
  /** A refusal; a past time is shown on its field, which takes the focus. */
  const refuse = (refused: MessageError) => {
    setError(refused);
    if (refused !== 'past_time') return;
    // The day when the day itself is past, else the time.
    setPast(form.day < gulfFields(new Date()).day ? 'day' : 'time');
    focusInvalid();
  };

  const view: ComposeView = {
    form,
    count,
    missing: missingFields(form),
    busy,
    error,
    past: error === 'past_time' ? past : null,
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
      // The server refuses it too; this says so before the confirm step.
      if (form.when === 'later' && sendTime(toInput(form).at, new Date()) <= new Date()) return refuse('past_time');
      setConfirming(true);
    },
    onCancel: () => setConfirming(false),
    onConfirm: () =>
      run(async () => {
        const result = await saveMessage(editing, toInput(form)).catch(() => ({ error: 'failed' as const }));
        setConfirming(false);
        if (result.error) refuse(result.error);
        else router.push('/ops/notifications' as Route);
      }),
  };
  return { ...view, formRef };
}
