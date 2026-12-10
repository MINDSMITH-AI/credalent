import type {
  CalibrationSummary,
  REASON_MAX as AssessmentReasonMax,
  VIEWS as AssessmentViews,
  View,
} from '@credalent/assessment';
import { z } from 'zod';

export type { View };

// Types only from the module: its value exports reach the browser bundle with every other module's contracts (node:net).
// The types make these fail to compile if assessment's constants change.
export const VIEWS: typeof AssessmentViews = ['agree', 'higher', 'lower'];
export const REASON_MAX: typeof AssessmentReasonMax = 2000;

/**
 * What the browser sends: ids, the view, the reason and, for a view confirmed from an AI draft, the draft's seal. The
 * browser never says who wrote a view: the server stores `ai_draft` only for its own seal, unchanged (AIV-P2-142).
 */
export const recordSchema = z.strictObject({
  calibrationId: z.uuid(),
  candidateId: z.uuid(),
  view: z.enum(VIEWS),
  reason: z.string().max(REASON_MAX).optional(),
  draft: z.string().max(100).optional(),
});
export type RecordInput = z.infer<typeof recordSchema>;
/** "Confirm all": the views of the six, stored together or not at all. */
export const confirmSchema = z.array(recordSchema).min(1).max(6);
export type RecordResult = { ok: true } | { ok: false; error: 'invalid' | 'failed' };

/** "Should be higher" and "Should be lower" need a reason; "Agree" takes none (the table's check says the same). */
export const needsReason = (view: View | null): view is 'higher' | 'lower' => view === 'higher' || view === 'lower';

/** The one-line summary: the competency that adds most to the backed score and its level; a claim says so (AGENTS.md 1.6). */
export type CardReason = { competency: string; level: number; claim: boolean };

/** One of the six, as the page shows it. `view` and `text` are the member's own saved view and reason. */
export type CalibrateCard = {
  candidateId: string;
  rank: number;
  name: string | null;
  backedScore: number;
  reason: CardReason | null;
  view: View | null;
  text: string;
};

export type CalibrateData =
  | { status: 'awaitingRubric'; jobId: string }
  | { status: 'nobody'; jobId: string }
  | {
      status: 'ready';
      jobId: string;
      calibrationId: string;
      cards: CalibrateCard[];
      /** The member's own count, with the AI-drafted part of what they recorded. */
      mine: { name: string; agreed: number; recorded: number; drafted: number; of: number };
      others: { name: string; agreed: number; of: number }[];
      /** Candidates the people moved the same way, with the rank they hold now. */
      movedTogether: { name: string | null; view: 'higher' | 'lower'; rank: number }[];
      /** Everyone's "higher" and "lower" views: the suggested scoring guide change is asked again when it grows. */
      reasons: number;
      /** The member may propose a new scoring guide version or keep this one (`rubric.edit`, AIV-P2-072). */
      canPropose: boolean;
    };

/**
 * The page's data from assessment's summary. Names come from intake and members from identity, joined by the app;
 * `competencyName` from the approved rubric. A competency the rubric does not name is left out, never shown raw.
 */
export function calibrateData(
  jobId: string,
  summary: CalibrationSummary,
  me: { userId: string; name: string },
  names: ReadonlyMap<string, string | null>,
  members: ReadonlyMap<string, string>,
  competencyName: (id: string) => string | undefined,
  canPropose = false,
): CalibrateData {
  if (summary.status === 'awaiting_rubric') return { status: 'awaitingRubric', jobId };
  if (summary.status === 'not_started' || summary.rows.length === 0) return { status: 'nobody', jobId };
  const of = summary.candidateIds.length;
  const mine = summary.views.filter((v) => v.userId === me.userId);
  const rows = summary.rows.toSorted((a, b) => a.rank - b.rank);
  const person = summary.people.find((p) => p.userId === me.userId);
  return {
    status: 'ready',
    jobId,
    calibrationId: summary.calibrationId,
    cards: rows.map((row) => {
      const own = mine.find((v) => v.candidateId === row.candidateId);
      const competency = row.cited && competencyName(row.cited.competencyId);
      return {
        candidateId: row.candidateId,
        rank: row.rank,
        name: names.get(row.candidateId) ?? null,
        backedScore: row.backedScore,
        // SAFETY: `claim` passes through as the snapshot has it, so a claim's line is always labelled a claim.
        reason: row.cited && competency ? { competency, level: row.cited.level, claim: row.cited.claim } : null,
        view: own?.view ?? null,
        text: own?.reason ?? '',
      };
    }),
    mine: {
      name: me.name,
      agreed: person?.agreed ?? 0,
      recorded: person?.recorded ?? 0,
      drafted: person?.drafted ?? 0,
      of,
    },
    others: summary.people
      .filter((p) => p.userId !== me.userId && p.recorded > 0)
      .map((p) => ({ name: members.get(p.userId) ?? '', agreed: p.agreed, of })),
    movedTogether: summary.movedTogether.flatMap(({ candidateId, view }) => {
      const row = rows.find((r) => r.candidateId === candidateId);
      return row ? [{ name: names.get(candidateId) ?? null, view, rank: row.rank }] : [];
    }),
    reasons: summary.views.filter((v) => v.view !== 'agree').length,
    canPropose,
  };
}

/** `saved`: the last view and reason the server holds; `needsReason`: higher or lower left the card with no reason. */
export type CardStatus = 'idle' | 'saving' | 'saved' | 'failed' | 'needsReason';
export type CardState = { view: View | null; text: string; status: CardStatus };

export type CardsView = {
  state: (candidateId: string) => CardState;
  /** The card whose reason field takes focus now (a person chose higher or lower), else null. */
  focus: { candidateId: string } | null;
  /** `focus` false for an arrow key, so arrowing through the radios does not pull focus away mid-choice. */
  onChoose: (candidateId: string, view: View, focus: boolean) => void;
  onReason: (candidateId: string, text: string) => void;
  /** Leaving the card: a view with a reason is saved, one without says a reason is needed. */
  onLeave: (candidateId: string) => void;
  onRetry: (candidateId: string) => void;
  /** Views "Confirm all" stored (AIV-P2-142): the cards show them as saved. */
  onConfirmed: (views: readonly RecordInput[]) => void;
};
