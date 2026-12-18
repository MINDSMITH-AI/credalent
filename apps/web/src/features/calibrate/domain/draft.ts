import type { CalibrationDraft } from '@credalent/assessment';
import { needsReason, type RecordInput, type View } from './calibrate.ts';

// "Calibrate with AI" (AIV-P2-142), pure: the six drafts as the preview holds them until the person confirms. Nothing
// is stored before "Confirm all"; Discard drops them.

export type Draft = CalibrationDraft;

/** What drafting gave the page: the six drafts (`draft` null: no draft for that candidate), or nothing at all. */
export type DraftOutcome =
  | { status: 'drafted'; calibrationId: string; drafts: { candidateId: string; draft: Draft | null }[] }
  | { status: 'failed' };

/** One card of the preview: the draft as drafted, and the person's view and reason, prefilled from it. */
export type DraftCard = { candidateId: string; draft: Draft | null; view: View | null; text: string; editing: boolean };

export const draftCards = (drafts: Extract<DraftOutcome, { status: 'drafted' }>['drafts']): DraftCard[] =>
  drafts.map(({ candidateId, draft }) => ({
    candidateId,
    draft,
    view: draft?.view ?? null,
    text: draft?.reason ?? '',
    editing: false,
  }));

/** Whether the person changed the drafted view or reason: the card then states "Your view", as the server stores it. */
export const edited = (card: DraftCard) =>
  card.draft !== null && (card.view !== card.draft.view || card.text.trim() !== (card.draft.reason ?? ''));

/** "Confirm all" is ready when a card has a view and every higher or lower has its reason. */
export const confirmable = (cards: readonly DraftCard[]) =>
  cards.some((c) => c.view) && cards.every((c) => !needsReason(c.view) || c.text.trim() !== '');

/** The views "Confirm all" stores: each card with a view, with its draft's seal so the server can tell it was unchanged. */
export const toConfirm = (calibrationId: string, cards: readonly DraftCard[]): RecordInput[] =>
  cards.flatMap(({ candidateId, view, text, draft }) =>
    view
      ? [
          {
            calibrationId,
            candidateId,
            view,
            ...(needsReason(view) && { reason: text.trim() }),
            ...(draft && { draft: draft.seal }),
          },
        ]
      : [],
  );

/** The draft preview as the page shows it: `open` while the person reviews the six drafts. */
export type DraftView = {
  status: 'idle' | 'drafting' | 'failed' | 'open';
  cards: DraftCard[];
  confirmable: boolean;
  onDraft: () => void;
  onDiscard: () => void;
  /** Rejects when nothing was stored, so the preview says so and stays open. */
  onConfirm: () => Promise<void>;
  onEdit: (candidateId: string) => void;
  onLeaveOut: (candidateId: string) => void;
  onChoose: (candidateId: string, view: View) => void;
  onReason: (candidateId: string, text: string) => void;
};
