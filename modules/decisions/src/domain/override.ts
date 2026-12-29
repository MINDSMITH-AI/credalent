// "Ranking overridden" for the operator console (AIV-P5-024). Pure: counts only, never a candidate or a score.
import type { DecisionValue } from './pack.ts';

/** A recorded decision with the scores its member had when they joined the pack (`pack_member`). */
export type DecidedMember = {
  packId: string;
  decision: DecisionValue;
  backedScore: number;
  upperBound: number;
  decidedAt: Date;
};

/** The decisions of one Gulf calendar month (`YYYY-MM`) and how many of them went against the ranking's order. */
export type MonthOverrides = { month: string; decisions: number; overridden: number };

/**
 * Whether the stored scores put `a` above `b`: by backed score, then "up to", as the ranking orders them. With nothing
 * backed the ranking only bands people, and the band is not stored, so two such members count as tied.
 */
const higher = (a: DecidedMember, b: DecidedMember) =>
  a.backedScore > b.backedScore ||
  (a.backedScore === b.backedScore && a.backedScore > 0 && a.upperBound > b.upperBound);

/**
 * Overridden is the share of recorded decisions that advance a lower-ranked candidate while a higher-ranked one in the
 * same pack was held or not advanced. `members` holds every decision of each pack it names. No rank is stored at
 * decision time, so the order is that of the scores kept when each member joined the pack, and a ranked candidate who
 * was never put in the pack is not compared.
 */
export function overriddenByMonth(members: readonly DecidedMember[]): MonthOverrides[] {
  const passedOver = Map.groupBy(
    members.filter((m) => m.decision !== 'advance'),
    (m) => m.packId,
  );
  const months = new Map<string, MonthOverrides>();
  for (const m of members) {
    // Asia/Dubai is UTC+4 all year, so a fixed offset is exact.
    const month = new Date(m.decidedAt.getTime() + 4 * 3_600_000).toISOString().slice(0, 7);
    const seen = months.get(month) ?? { month, decisions: 0, overridden: 0 };
    const override = m.decision === 'advance' && (passedOver.get(m.packId) ?? []).some((other) => higher(other, m));
    months.set(month, { month, decisions: seen.decisions + 1, overridden: seen.overridden + Number(override) });
  }
  return [...months.values()];
}
