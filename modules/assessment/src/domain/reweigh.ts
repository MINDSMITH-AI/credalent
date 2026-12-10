// The effect of a suggested rubric change (AIV-P2-072): stored results scored again under other weights. Pure: it writes
// nothing, changes no stored score and is never kept as a ranking. The job's ranking stays on its approved rubric
// version until a person approves the new one (AIV-P1-031).
import { MAX_MOVE } from '@credalent/ai';
import { z } from 'zod';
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

/**
 * "Propose as rubric version N" as the page sends it back: the version it was suggested on, the weight changes and the
 * views it cites. The changes keep the total (what one competency gains others lose), name each competency once and
 * change each by at most `MAX_MOVE` points; the use case checks `from` against the approved version. Issue messages name the rule only.
 */
export const proposalInput = z
  .strictObject({
    jobId: z.uuid(),
    rubricVersionId: z.uuid(),
    weights: z
      .array(
        z.strictObject({
          competencyId: z.uuid(),
          from: z.int().min(1).max(100),
          to: z.int().min(1).max(100),
        }),
      )
      .min(2)
      .max(3),
    views: z
      .array(z.strictObject({ candidateId: z.uuid(), userId: z.uuid() }))
      .min(1)
      .max(60),
  })
  .refine((p) => p.weights.reduce((sum, w) => sum + w.to - w.from, 0) === 0, {
    path: ['weights'],
    message: 'weights_total',
  })
  .refine((p) => new Set(p.weights.map((w) => w.competencyId)).size === p.weights.length, {
    path: ['weights'],
    message: 'competency_twice',
  })
  .refine((p) => p.weights.every((w) => w.from !== w.to), { path: ['weights'], message: 'no_change' })
  // The suggestion's own limit (assessment.suggestRubricChange): a proposal "From calibration" moves no more.
  .refine((p) => p.weights.every((w) => Math.abs(w.to - w.from) <= MAX_MOVE), {
    path: ['weights'],
    message: 'move_too_large',
  });
export type ProposalInput = z.input<typeof proposalInput>;
