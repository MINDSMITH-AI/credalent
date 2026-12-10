// The effect of a suggested rubric change (AIV-P2-072): stored results scored again under other weights. Pure: it writes
// nothing, changes no stored score and is never kept as a ranking. The job's ranking stays on its approved rubric
// version until a person approves the new one (AIV-P1-031).
import { scoresOf, type Assessment } from './assess.ts';

/** One competency's weight now (`from`) and under the suggestion (`to`), whole percentages. */
export type WeightChange = { competencyId: string; from: number; to: number };

/** Every result with each changed competency's weight and both scores recomputed; every other field as stored. */
export function reweighed<R extends Pick<Assessment, 'competencies' | 'backedScore' | 'upperBound'>>(
  results: readonly R[],
  changes: readonly WeightChange[],
): R[] {
  const to = new Map(changes.map((c) => [c.competencyId, c.to]));
  return results.map((r) => {
    const competencies = r.competencies.map((c) => ({
      ...c,
      weightPercent: to.get(c.competencyId) ?? c.weightPercent,
    }));
    return { ...r, competencies, ...scoresOf({ competencies }) };
  });
}
