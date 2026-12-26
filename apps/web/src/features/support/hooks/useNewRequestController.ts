import { zodResolver } from '@hookform/resolvers/zod';
import type { Context } from '@credalent/support';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { usePending } from '@/features/pending';
import { buildContext, requestForm, type NewRequestView, type RequestForm } from '../domain/help.ts';
import { sendRequest } from '../services/actions.ts';
import { cameFrom, forgetError } from '../services/pageMemory.ts';

const subscribeNever = () => () => undefined;

export type NewRequestServices = { sendRequest: typeof sendRequest };

/**
 * "Ask for help" (AIV-P2-185). One request key per form, so "Try again" and a second press send one request. A failed
 * send keeps everything typed. The context is read once the page is in the browser, and shown before it is sent.
 */
export function useNewRequestController(services: NewRequestServices = { sendRequest }): NewRequestView {
  const router = useRouter();
  const [requestKey] = useState(() => crypto.randomUUID());
  // Read once, in the browser only: the server renders "None" and the context does not change while the form is open.
  const [read] = useState(() => {
    let cached: Context | undefined;
    return () => (cached ??= buildContext({ ...cameFrom(), userAgent: navigator.userAgent, now: new Date() }));
  });
  const context = useSyncExternalStore<Context | null>(subscribeNever, read, () => null);
  const [pending, run] = usePending();
  const [failed, setFailed] = useState(false);
  // Once sent, the button stays off while the request page loads.
  const [sent, setSent] = useState(false);
  const form = useForm<RequestForm>({
    resolver: zodResolver(requestForm),
    defaultValues: { subject: 'broken', title: '', text: '', stuck: 'slow' },
  });
  const [subject, stuck] = useWatch({ control: form.control, name: ['subject', 'stuck'] });

  return {
    title: form.register('title'),
    text: form.register('text'),
    errors: { title: !!form.formState.errors.title, text: !!form.formState.errors.text },
    subject,
    stuck,
    onSubject: (value: string) => form.setValue('subject', value as RequestForm['subject']),
    onStuck: (value: string) => form.setValue('stuck', value as RequestForm['stuck']),
    context,
    pending: pending || sent,
    failed,
    // The whole submit is one action: the check of the fields is a step of it, so a second press sends nothing.
    onSubmit: () =>
      void run(() =>
        form.handleSubmit(async (values) => {
          setFailed(false);
          try {
            const id = await services.sendRequest({ ...values, requestKey, context: context ?? {} });
            forgetError();
            setSent(true);
            router.push(`/app/help/${id}` as Route);
          } catch {
            setFailed(true);
          }
        })(),
      ),
  };
}
