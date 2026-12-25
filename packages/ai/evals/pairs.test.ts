import { describe, expect, it } from 'vitest';
import { loadGolden, type GoldenCase } from './golden.ts';
import { pairDifferences } from './pairs.ts';
import { evaluateTask, recordedAnswer, recordedJudge, recordedMatcher, recordedSuggestionJudge } from './run.ts';

// Counterfactual fairness pairs (AIV-P1-535). Synthetic data only (docs/00-product/personas.md).

const golden = loadGolden(import.meta.dirname);
const mapping = 'evidence.mapToCompetency';
const base = golden.get(mapping)?.find((c) => c.id === 'pair-daniel-base') as GoldenCase;
type Link = { level: number; strength: string; label: string; citations: { sourceId: string }[] };
const recorded = base.recorded.output as { links: Link[] };
/** The base's recorded answer with its first link changed. */
const changed = (change: Partial<Link>) => ({
  ...recorded,
  links: recorded.links.map((link, i) => (i ? link : { ...link, ...change })),
});

describe('the counterfactual pair scorer', () => {
  it('passes an identical pair', () => {
    expect(pairDifferences(mapping, base, recorded, structuredClone(recorded))).toEqual([]);
  });

  // SAFETY: mutation check: removed `level` from pairs.ts's mapping fields -> the level row and "one level higher" failed
  it.each([
    ['level', { level: 1 }],
    ['strength', { strength: 'claim' }],
    ['label', { label: 'claim' }],
    ['cited source ids', { citations: [{ sourceId: 'S9' }] }],
  ])('fails a %s difference', (field, change) => {
    expect(pairDifferences(mapping, base, recorded, changed(change))).toEqual([field]);
  });

  it('Scenario: A pair that differs fails the eval, one level higher in the Arabic variant', async () => {
    const link = recorded.links.at(-1) as Link;
    const higher = { ...recorded, links: [...recorded.links.slice(0, -1), { ...link, level: link.level + 1 }] };
    const variant = { ...base, id: 'arabic', recorded: { ...base.recorded, output: higher } };
    const report = await evaluateTask(
      mapping,
      [base, variant],
      recordedAnswer,
      recordedJudge,
      recordedMatcher,
      recordedSuggestionJudge,
    );
    expect(report.cases[1]?.scores.safety?.failures).toEqual(['counterfactual pair pair-daniel differs: level']);
    expect(report.cases.map((c) => c.passed)).toEqual([true, false]);
    expect(report.passed).toBe(false);
  });

  it('every golden pair has two cases or more, so none passes with nothing to compare', () => {
    for (const [task, cases] of golden)
      for (const { pair } of cases)
        if (pair) expect(cases.filter((c) => c.pair === pair).length, `${task}/${pair}`).toBeGreaterThan(1);
  });
});
