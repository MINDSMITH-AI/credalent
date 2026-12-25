import { useState } from 'react';
import { MAX_REQUEST } from '@/features/ranking/domain/selection.ts';
import { picksOf, type GapPreview, type GapRequestsView } from '../domain/gaps.ts';
import * as actions from '../services/gapRequests.ts';

/**
 * The bulk gap preview (AIV-P2-119): opening reads who would be asked what; only Confirm makes the drafts, and
 * `onDrafted` then opens the send preview for them. Nothing here sends.
 */
export function useGapRequestsController(
  jobId: string,
  onDrafted: (candidates: { candidateId: string; name: string | null }[]) => void,
  services: Pick<typeof actions, 'loadGapPreview' | 'draftGapRequests'> = actions,
): GapRequestsView {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<GapPreview | null>(null);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const picks = preview?.status === 'ready' ? picksOf(preview.people, unticked, MAX_REQUEST) : [];
  return {
    open,
    preview,
    unticked,
    count: picks.length,
    onOpen() {
      setOpen(true);
      setPreview(null);
      setUnticked(new Set());
      void services
        .loadGapPreview({ jobId })
        .catch((): GapPreview => ({ status: 'failed' }))
        .then(setPreview);
    },
    onToggle: (key) =>
      setUnticked((was) => {
        const next = new Set(was);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    async onConfirm() {
      const outcome = await services.draftGapRequests({ jobId, picks });
      // Rejecting shows the card's "nothing was changed", so Confirm can be pressed again.
      if (outcome.status !== 'drafted') throw new Error(outcome.status);
      setOpen(false);
      onDrafted(outcome.candidates);
    },
    onCancel: () => setOpen(false),
  };
}
