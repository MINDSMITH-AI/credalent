import { useRef, useState } from 'react';
import { MAX_REQUEST } from '@/features/ranking/domain/selection.ts';
import { picksOf, toDraft, type GapPreview, type GapRequestsView, type Skipped } from '../domain/gaps.ts';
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
  const [skipped, setSkipped] = useState<Skipped[]>([]);
  // A slow first read never overwrites a later opening's.
  const reading = useRef(0);
  const people = preview?.status === 'ready' ? preview.people : [];
  const picks = picksOf(people, unticked, MAX_REQUEST);
  const later = new Set(
    picksOf(people.filter(toDraft), unticked, people.length)
      .slice(MAX_REQUEST)
      .map((p) => p.candidateId),
  );
  return {
    open,
    preview,
    unticked,
    count: picks.length,
    later,
    skipped,
    onOpen() {
      setOpen(true);
      setPreview(null);
      setUnticked(new Set());
      setSkipped([]);
      const at = ++reading.current;
      void services
        .loadGapPreview({ jobId })
        .catch((): GapPreview => ({ status: 'failed' }))
        .then((read) => at === reading.current && setPreview(read));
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
      setSkipped(outcome.skipped);
      if (outcome.candidates.length > 0) onDrafted(outcome.candidates);
    },
    onCancel: () => setOpen(false),
  };
}
