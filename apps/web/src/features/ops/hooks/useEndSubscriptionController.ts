import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import type { EndSubscriptionPreview, EndSubscriptionView, PlanRefusal } from '../domain/account.ts';
import { reasonReady } from '../domain/workspaces.ts';
import { confirmSubscriptionEnd, previewSubscriptionEnd } from '../services/account.ts';

/** `today` is the server's Gulf day, so the form and the server refuse the same past days. */
export type EndingSubscription = { workspaceId: string; today: string; ended: boolean };

/**
 * "End subscription" (AIV-P5-079): the day, the server's preview of it, then the confirm with a reason. Changing the day
 * drops the preview, so what is confirmed is what was shown; nothing is written before Confirm.
 */
export function useEndSubscriptionController({ workspaceId, today, ended }: EndingSubscription): EndSubscriptionView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [endsOn, setEndsOn] = useState('');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<EndSubscriptionPreview | null>(null);
  const [refusal, setRefusal] = useState<PlanRefusal | null>(null);
  const [done, setDone] = useState(false);
  // Running again (the end was taken back): the last "will end" confirmation no longer holds.
  const [wasEnded, setWasEnded] = useState(ended);
  if (wasEnded !== ended) {
    setWasEnded(ended);
    if (!ended) setDone(false);
  }
  const [previewing, startPreview] = useTransition();
  // Counts what was asked: an answer to a day edited since is dropped.
  const asked = useRef(0);
  const fields = { workspaceId, endsOn };
  return {
    ended,
    today,
    open,
    onOpenChange: (next) => {
      setOpen(next);
      asked.current += 1;
      if (!next) return;
      setEndsOn('');
      setReason('');
      setPreview(null);
      setRefusal(null);
      setDone(false);
    },
    endsOn,
    onEndsOnChange: (value) => {
      asked.current += 1;
      setEndsOn(value);
      setPreview(null);
      setRefusal(null);
    },
    previewing,
    onPreview: () => {
      asked.current += 1;
      const request = asked.current;
      // The server's rule, said at once: no day, or a day before today, is never sent.
      if (!endsOn) return setRefusal({ error: 'ends_on_required' });
      if (endsOn < today) return setRefusal({ error: 'ends_on_invalid' });
      startPreview(async () => {
        // A failure stays in the dialog: thrown out of a transition it would reach the error page.
        const result = await previewSubscriptionEnd(fields).catch(() => ({ ok: false, error: 'failed' }) as const);
        if (request !== asked.current) return;
        setPreview(result.ok ? result.value : null);
        setRefusal(result.ok ? null : result);
      });
    },
    preview,
    refusal,
    reason,
    onReasonChange: setReason,
    canConfirm: preview !== null && reasonReady(reason),
    onConfirm: async () => {
      if (!preview) return false;
      const result = await confirmSubscriptionEnd({ ...fields, reason });
      if (!result.ok) {
        setRefusal(result);
        setPreview(null);
        return false;
      }
      setOpen(false);
      setDone(true);
      router.refresh();
      return true;
    },
    done,
  };
}
