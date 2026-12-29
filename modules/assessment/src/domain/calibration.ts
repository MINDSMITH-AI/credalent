// Calibrate (AIV-P2-070): before interviews the recruiter and the hiring owner each say, for six candidates, whether
// the ranking has them right. Pure. A view is a person's judgement for tuning the rubric (AIV-P2-072): nothing that
// scores or ranks reads it (architecture rule `calibration-not-ranking`, AGENTS.md 1.5).
import { z } from 'zod';

export const VIEWS = ['agree', 'higher', 'lower'] as const;
export type View = (typeof VIEWS)[number];

/**
 * Who wrote a view: the person, or an AI draft the person confirmed unchanged (owner amendment, 10 Dec 2026). Any edit
 * makes it the person's. Either way a person confirmed it and is its actor.
 */
export const ORIGINS = ['person', 'ai_draft'] as const;
export type Origin = (typeof ORIGINS)[number];

/** A reason is at most this long (the table's check says the same). */
export const REASON_MAX = 2000;

/** What the selection reads of a ranking row. */
export type Ranked = { candidateId: string; rank: number; backedScore: number; upperBound: number };

/** The row with the widest claim range ("up to" minus backed), the higher rank on a tie; undefined for none. */
const widest = (rows: readonly Ranked[]) =>
  rows.reduce<Ranked | undefined>(
    (best, r) => (!best || r.upperBound - r.backedScore > best.upperBound - best.backedScore ? r : best),
    undefined,
  );

/**
 * The six to calibrate, in rank order: ranks 1 to 4, the widest claim range in ranks 5 to 10, and the widest below rank
 * 10, so blind spots show up (Calibrate artboard). Fewer than six ranked: all of them. With six to ten ranked and none
 * below rank 10, the second pick is the next widest in ranks 5 to 10, so there are still six to check.
 */
export function chooseSix(ranking: readonly Ranked[]): string[] {
  const rows = ranking.toSorted((a, b) => a.rank - b.rank);
  if (rows.length < 6) return rows.map((r) => r.candidateId);
  const middle = rows.slice(4, 10);
  const below = rows.slice(10);
  const near = widest(middle);
  const far = widest(below.length > 0 ? below : middle.filter((r) => r !== near));
  const picks = new Set([...rows.slice(0, 4), near, far]);
  return rows.filter((r) => picks.has(r)).map((r) => r.candidateId);
}

/**
 * `recordView`'s input. "Should be higher" and "Should be lower" need a reason; "Agree" takes none, as the table's
 * check constraint says. The issue messages name the field only: never the reason or the candidate (AGENTS.md 1.2).
 */
export const viewInput = z
  .strictObject({
    calibrationId: z.uuid(),
    candidateId: z.uuid(),
    view: z.enum(VIEWS),
    reason: z.string().trim().max(REASON_MAX).nullish(),
    // The seal of the AI draft the person confirms (AIV-P2-142). The origin is never the caller's word: the server
    // stores `ai_draft` only when the seal is its own for this view and reason, unchanged.
    draft: z.string().max(100).nullish(),
  })
  .refine((v) => v.view === 'agree' || !!v.reason, { path: ['reason'], message: 'reason_required' })
  .refine((v) => v.view !== 'agree' || !v.reason, { path: ['reason'], message: 'reason_not_taken' })
  .transform((v) => ({ ...v, reason: v.reason || null }));
export type ViewInput = z.input<typeof viewInput>;

/** One person's view of one candidate. */
export type RecordedView = { userId: string; candidateId: string; view: View; reason: string | null; origin: Origin };

/** Per person, how many of the six they agreed with, how many they have judged, and how many of those an AI drafted. */
export type PersonAgreement = { userId: string; agreed: number; recorded: number; drafted: number };

/** A candidate that two or more people moved the same way. */
export type MovedTogether = { candidateId: string; view: Exclude<View, 'agree'> };

/**
 * "{n} of 6 agreed" and "{m} drafted by AI" per person, and the candidates both people moved the same way (two or more, so a third person on
 * the job counts too), in the six's order. People are listed in the order of their views; `views` hold one view per
 * person and candidate.
 */
export function agreement(
  candidateIds: readonly string[],
  views: readonly RecordedView[],
): { people: PersonAgreement[]; movedTogether: MovedTogether[] } {
  const people = new Map<string, PersonAgreement>();
  for (const v of views) {
    const person = people.get(v.userId) ?? { userId: v.userId, agreed: 0, recorded: 0, drafted: 0 };
    people.set(v.userId, {
      ...person,
      agreed: person.agreed + Number(v.view === 'agree'),
      recorded: person.recorded + 1,
      drafted: person.drafted + Number(v.origin === 'ai_draft'),
    });
  }
  const movedTogether = candidateIds.flatMap((candidateId) =>
    (['higher', 'lower'] as const)
      .filter((view) => views.filter((v) => v.candidateId === candidateId && v.view === view).length >= 2)
      .map((view) => ({ candidateId, view })),
  );
  return { people: [...people.values()], movedTogether };
}

/** The views of one Gulf calendar month (`YYYY-MM`): how many there are and how many say "Agree". */
export type MonthAgreement = { month: string; views: number; agreed: number };

/**
 * Calibration agreement (AIV-P5-024): agreement is the share of calibration views that are "Agree", by the month the
 * view was last recorded. A view is stored only once a person confirms it (AI drafts included), one per person,
 * calibration and candidate. A later change replaces it and moves it to that month.
 */
export function agreementByMonth(views: readonly { view: View; recordedAt: Date }[]): MonthAgreement[] {
  const months = new Map<string, MonthAgreement>();
  for (const { view, recordedAt } of views) {
    // Asia/Dubai is UTC+4 all year, so a fixed offset is exact.
    const month = new Date(recordedAt.getTime() + 4 * 3_600_000).toISOString().slice(0, 7);
    const seen = months.get(month) ?? { month, views: 0, agreed: 0 };
    months.set(month, { month, views: seen.views + 1, agreed: seen.agreed + Number(view === 'agree') });
  }
  return [...months.values()];
}
