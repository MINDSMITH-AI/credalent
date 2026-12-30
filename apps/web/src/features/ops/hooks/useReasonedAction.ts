import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import type { RemovalView } from '../domain/removal.ts';
import { reasonReady } from '../domain/workspaces.ts';

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * A change with a required reason on the preview-confirm card (AIV-P2-240): what it would do is loaded when the card
 * opens (`load`), nothing is written before Confirm, and a refusal stays on the card as its code.
 */
export function useReasonedAction<P = undefined>({
  load,
  confirm,
  onDone,
  blocked,
  again = false,
}: {
  load?: () => Promise<Result<P>>;
  confirm: (reason: string, preview: P | null) => Promise<Result<unknown>>;
  onDone?: () => void;
  /** A preview that says the change cannot be made. */
  blocked?: (preview: P) => boolean;
  /** True once the change can be made anew: the last success notice is then dropped. */
  again?: boolean;
}): RemovalView<P> {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<P | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [was, setWas] = useState(again);
  if (was !== again) {
    setWas(again);
    if (again) setDone(false);
  }
  // An answer for a card closed or reopened since is dropped.
  const asked = useRef(0);
  return {
    open,
    onOpenChange: (next) => {
      setOpen(next);
      asked.current += 1;
      if (!next) return;
      setReason('');
      setPreview(null);
      setFailure(null);
      setDone(false);
      if (!load) return;
      const request = asked.current;
      void load()
        .catch(() => ({ ok: false, error: 'failed' }) as const)
        .then((result) => {
          if (request !== asked.current) return;
          if (result.ok) setPreview(result.value);
          else setFailure(result.error);
        });
    },
    preview,
    failure,
    reason,
    onReasonChange: setReason,
    canConfirm: reasonReady(reason) && (!load || (preview !== null && !blocked?.(preview))),
    onConfirm: async () => {
      setFailure(null);
      const result = await confirm(reason, preview);
      if (!result.ok) {
        setFailure(result.error);
        // The card stays open: its failure line shows only when this rejects.
        throw new Error(result.error);
      }
      setOpen(false);
      setDone(true);
      onDone?.();
      router.refresh();
    },
    done,
  };
}
