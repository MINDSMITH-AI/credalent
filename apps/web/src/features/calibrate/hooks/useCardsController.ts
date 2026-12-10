import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { needsReason, type CalibrateCard, type CardsView, type CardState, type View } from '../domain/calibrate.ts';
import * as actions from '../services/recordView.ts';

/**
 * The six cards' views (AIV-P2-071): "Agree" saves at once; "Should be higher" or "lower" shows the reason field,
 * takes focus into it and saves when the person leaves the card with a reason. A failed save keeps the choice and the
 * reason and says so; "Try again" sends them again. The page is read again after each save, so "Agreement so far" and
 * the job header follow. Nothing here changes a score, rank or stage.
 */
export function useCardsController(
  calibrationId: string,
  cards: readonly CalibrateCard[],
  services: Pick<typeof actions, 'recordView'> = actions,
): CardsView {
  const router = useRouter();
  const [states, setStates] = useState<Record<string, CardState>>(() =>
    Object.fromEntries(cards.map((c) => [c.candidateId, { view: c.view, text: c.text, status: 'idle' as const }])),
  );
  const [focus, setFocus] = useState<CardsView['focus']>(null);
  // What the server holds per card, so a second blur with nothing new sends nothing.
  const sent = useRef(new Map(cards.flatMap((c) => (c.view ? [[c.candidateId, `${c.view}|${c.text}`] as const] : []))));
  const idle: CardState = { view: null, text: '', status: 'idle' };
  const patch = (id: string, change: Partial<CardState>) =>
    setStates((now) => ({ ...now, [id]: { ...(now[id] ?? idle), ...change } }));

  // One save per card at a time: a blur and a click on the same view send it once.
  const flight = useRef(new Set<string>());
  async function save(id: string, view: View, text: string) {
    if (flight.current.has(id)) return;
    flight.current.add(id);
    try {
      await send(id, view, text);
    } finally {
      flight.current.delete(id);
    }
  }

  async function send(id: string, view: View, text: string) {
    const reason = needsReason(view) ? text.trim() : undefined;
    patch(id, { status: 'saving' });
    try {
      const result = await services.recordView({ calibrationId, candidateId: id, view, ...(reason && { reason }) });
      if (!result.ok) return patch(id, { status: 'failed' });
    } catch {
      // The choice and the reason stay in the card (AIV-P2-064).
      return patch(id, { status: 'failed' });
    }
    sent.current.set(id, `${view}|${text}`);
    patch(id, { status: 'saved' });
    // One re-read: the job header and "Agreement so far" follow.
    router.refresh();
  }

  const state = (id: string) => states[id] ?? idle;
  return {
    state,
    focus,
    onChoose(id, view, wantFocus) {
      // A reason belongs to its direction: switching higher and lower, or to Agree, starts it again.
      patch(id, { view, status: 'idle', ...(view !== state(id).view && { text: '' }) });
      // An arrow key only passes over Agree on the way to another view: it is saved on leaving, not on each press.
      if (view === 'agree') {
        if (wantFocus) void save(id, view, '');
      } else if (wantFocus) setFocus({ candidateId: id });
    },
    onReason: (id, text) => patch(id, { text, status: 'idle' }),
    onLeave(id) {
      const { view, text } = state(id);
      if (view === 'agree' && sent.current.get(id) !== 'agree|') return void save(id, view, '');
      if (!needsReason(view) || state(id).status === 'saving') return;
      if (!text.trim()) return patch(id, { status: 'needsReason' });
      if (sent.current.get(id) !== `${view}|${text}`) void save(id, view, text);
    },
    onRetry(id) {
      const { view, text } = state(id);
      if (view) void save(id, view, text);
    },
    // "Confirm all" stored these (AIV-P2-142): the cards show them as saved, as the server now holds them.
    onConfirmed(views) {
      for (const { candidateId, view, reason = '' } of views) {
        sent.current.set(candidateId, `${view}|${reason}`);
        patch(candidateId, { view, text: reason, status: 'saved' });
      }
    },
  };
}
