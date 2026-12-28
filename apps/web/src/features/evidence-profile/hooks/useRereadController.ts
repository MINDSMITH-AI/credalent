import { useState } from 'react';
import { usePending } from '@/features/pending';
import {
  rereadKey,
  rereadOutcome,
  type RereadPreview,
  type RereadResult,
  type RereadState,
  type RereadTarget,
  type RereadView,
} from '../domain/reread.ts';
import { previewReread, rereadCv } from '../services/reread.ts';
import { useLiveRefresh } from './useCvRetryController.ts';

const failed = () => ({ ok: false, error: 'failed' }) as const;

/**
 * "Re-read CV and links" (AIV-P1-703), for the ranking's rows and the profile's CV card: the preview counts the links,
 * Confirm asks for the read, and the page refreshes until it ends and says what it queued. `states` are the page's own.
 */
export function useRereadController(states: readonly RereadState[]): RereadView {
  const [pending, run] = usePending();
  const [open, setOpen] = useState<{ key: string; plan: RereadPreview } | null>(null);
  const [asked, setAsked] = useState<{ key: string; result: RereadResult } | null>(null);
  const outcomeFor = (state: RereadState) =>
    asked?.key === rereadKey(state.target) ? rereadOutcome(asked.result, state) : null;
  useLiveRefresh(states.some((state) => outcomeFor(state) === 'running'));
  return {
    pending,
    planFor: (target) => (open?.key === rereadKey(target) ? open.plan : undefined),
    outcomeFor,
    onOpen(target) {
      const key = rereadKey(target);
      setOpen({ key, plan: 'counting' });
      setAsked(null);
      void previewReread(target)
        .catch(failed)
        // Closed, or another CV's preview opened meanwhile: this answer is no one's.
        .then((r) => setOpen((was) => (was?.key === key ? { key, plan: r.ok ? r.links : r.error } : was)));
    },
    onClose: () => setOpen(null),
    async onConfirm(target: RereadTarget) {
      await run(async () => {
        setAsked({ key: rereadKey(target), result: await rereadCv(target).catch(failed) });
        setOpen(null);
      });
    },
  };
}
