import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import type { RecordInput } from '../domain/calibrate.ts';
import { confirmable, draftCards, toConfirm, type DraftCard, type DraftView } from '../domain/draft.ts';
import * as drafting from '../services/draftViews.ts';
import * as recording from '../services/recordView.ts';

/**
 * "Calibrate with AI" (AIV-P2-142): asks for the six drafts, holds them in the preview, and stores them only on
 * "Confirm all", in one save. Discard drops them: nothing was stored. After a confirm the six cards show the stored
 * views (`onConfirmed`) and the page is read again, so "Agreement so far" and the job header follow.
 */
export function useDraftController(
  jobId: string,
  calibrationId: string,
  onConfirmed: (views: readonly RecordInput[]) => void,
  services: { draftViews: typeof drafting.draftViews; confirmViews: typeof recording.confirmViews } = {
    draftViews: drafting.draftViews,
    confirmViews: recording.confirmViews,
  },
  /** The people the page can show a card for: a draft for anyone else is dropped, never confirmed unseen. */
  canShow: (candidateId: string) => boolean = () => true,
): DraftView {
  const router = useRouter();
  const [status, setStatus] = useState<DraftView['status']>('idle');
  const [cards, setCards] = useState<DraftCard[]>([]);
  // Ranking has no calibration until the person asks: asking starts it and the draft gives its id (`calibrationId` is then '').
  const [started, setStarted] = useState('');
  // A ref, not state: two clicks in one tick both see the state from before (as PreviewConfirm guards Confirm).
  const asking = useRef(false);
  const patch = (id: string, change: (card: DraftCard) => Partial<DraftCard>) =>
    setCards((now) => now.map((card) => (card.candidateId === id ? { ...card, ...change(card) } : card)));

  return {
    status,
    cards,
    confirmable: confirmable(cards),
    async onDraft() {
      if (asking.current) return;
      asking.current = true;
      setStatus('drafting');
      const outcome = await services.draftViews(jobId).catch(() => ({ status: 'failed' as const }));
      asking.current = false;
      if (outcome.status === 'failed') return setStatus('failed');
      setStarted(outcome.calibrationId);
      setCards(draftCards(outcome.drafts).filter((card) => canShow(card.candidateId)));
      setStatus('open');
    },
    onDiscard() {
      setCards([]);
      setStatus('idle');
    },
    async onConfirm() {
      const views = toConfirm(calibrationId || started, cards);
      const result = await services.confirmViews(views);
      if (!result.ok) throw new Error('views not confirmed');
      onConfirmed(views);
      setCards([]);
      setStatus('idle');
      router.refresh();
    },
    onEdit: (id) => patch(id, (card) => ({ editing: !card.editing })),
    // The draft is left out: nothing of it is stored, and the card is the person's to fill or leave empty.
    onLeaveOut: (id) => patch(id, () => ({ draft: null, view: null, text: '', editing: false })),
    // A reason belongs to its direction: switching higher and lower, or to Agree, starts it again.
    onChoose: (id, view) => patch(id, (card) => ({ view, ...(view !== card.view && { text: '' }) })),
    onReason: (id, text) => patch(id, () => ({ text })),
  };
}
