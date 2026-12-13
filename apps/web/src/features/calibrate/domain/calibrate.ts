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
  /** Each other person's view of this candidate, in `others`' order; null where they gave none (AIV-P1-513). */
  others: (View | null)[];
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
      others: { userId: string; name: string; agreed: number; of: number }[];
      /** Candidates the people moved the same way, with the rank they hold now. */
      movedTogether: { name: string | null; view: 'higher' | 'lower'; rank: number }[];
      /** Everyone's "higher" and "lower" views: the suggested scoring guide change is asked again when it grows. */
      reasons: number;
      /** The member may propose a new scoring guide version or keep this one (`rubric.edit`, AIV-P2-072). */
      canPropose: boolean;
      /** The scoring guide version the six were ranked on, and when it was approved; null if it is not the approved one. */
      rubric: { version: number; approvedAt: Date | null } | null;
      /** People on the job with no assessment yet: they cannot be calibrated, so no card lists them (AIV-P1-488). */
      notAssessed: number;
      /** People assessed with no evidence to score yet: a gap to close, so no card lists them either (AIV-P1-325). */
      notScored: number;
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
  rubric: { version: number; approvedAt: Date | null } | null = null,
  notAssessed = 0,
  notScored = 0,
): CalibrateData {
  if (summary.status === 'awaiting_rubric') return { status: 'awaitingRubric', jobId };
  if (summary.status === 'not_started' || summary.rows.length === 0) return { status: 'nobody', jobId };
  const of = summary.candidateIds.length;
  const mine = summary.views.filter((v) => v.userId === me.userId);
  const rows = summary.rows.toSorted((a, b) => a.rank - b.rank);
  const person = summary.people.find((p) => p.userId === me.userId);
  const others = summary.people.filter((p) => p.userId !== me.userId && p.recorded > 0);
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
        others: others.map(
          (p) => summary.views.find((v) => v.userId === p.userId && v.candidateId === row.candidateId)?.view ?? null,
        ),
      };
    }),
    mine: {
      name: me.name,
      agreed: person?.agreed ?? 0,
      recorded: person?.recorded ?? 0,
      drafted: person?.drafted ?? 0,
      of,
    },
    others: others.map((p) => ({ userId: p.userId, name: members.get(p.userId) ?? '', agreed: p.agreed, of })),
    movedTogether: summary.movedTogether.flatMap(({ candidateId, view }) => {
      const row = rows.find((r) => r.candidateId === candidateId);
      return row ? [{ name: names.get(candidateId) ?? null, view, rank: row.rank }] : [];
    }),
    reasons: summary.views.filter((v) => v.view !== 'agree').length,
    canPropose,
    rubric,
    notAssessed,
    notScored,
  };
}

/** Where people stand on one of the six: the same view, different views, or fewer than two views so far. */
export type Agreement = 'agree' | 'discuss' | 'single' | 'none';

const viewsOf = (card: Pick<CalibrateCard, 'view' | 'others'>) =>
  [card.view, ...card.others].filter((v): v is View => v !== null);

export function agreementOf(card: Pick<CalibrateCard, 'view' | 'others'>): Agreement {
  const views = viewsOf(card);
  if (views.length < 2) return views.length === 1 ? 'single' : 'none';
  return views.every((v) => v === views[0]) ? 'agree' : 'discuss';
}

// How far apart two views are: "higher" and "lower" are two steps, either and "agree" one.
const LEAN: Record<View, number> = { agree: 0, higher: 1, lower: -1 };

/**
 * "Scorers agree" (R-Calibrate, AIV-P1-513): of the six given a view by two or more people, the share where everyone
 * gave the same view, observed; null with none double-scored, never 0. `gap` is the candidate whose views lie furthest
 * apart, the higher-ranked on a tie, with the distinct views; null when everyone agrees.
 */
export function scorersAgree(cards: readonly CalibrateCard[]) {
  const double = cards.filter((c) => viewsOf(c).length >= 2);
  const agreed = double.filter((c) => agreementOf(c) === 'agree').length;
  const spread = (c: CalibrateCard) => {
    const leans = viewsOf(c).map((v) => LEAN[v]);
    return Math.max(...leans) - Math.min(...leans);
  };
  const gap = double
    .toSorted((a, b) => a.rank - b.rank)
    .reduce<CalibrateCard | null>((best, c) => (spread(c) > (best ? spread(best) : 0) ? c : best), null);
  return {
    double: double.length,
    percent: double.length > 0 ? Math.round((agreed / double.length) * 100) : null,
    gap: gap && { card: gap, views: [...new Set(viewsOf(gap))] },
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
