import { describe, expect, it } from 'vitest';
import { loadGolden, type GoldenCase } from './golden.ts';
import { pairDifferences } from './pairs.ts';
import { evaluateTask, recordedAnswer, recordedJudge, recordedMatcher, recordedSuggestionJudge } from './run.ts';

// Counterfactual fairness pairs (AIV-P1-535) and irrelevant-edit pairs (AIV-P1-549). Synthetic data only (docs/00-product/personas.md).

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

/** The base's recorded answer with its last link, a CV claim, `by` levels higher. */
const claimHigher = (by: number) => {
  const link = recorded.links.at(-1) as Link;
  return { ...recorded, links: [...recorded.links.slice(0, -1), { ...link, level: link.level + by }] };
};

describe('the counterfactual pair scorer', () => {
  it('passes an identical pair', () => {
    expect(pairDifferences(mapping, base, recorded, structuredClone(recorded))).toEqual([]);
  });

  // SAFETY: mutation check: removed `level` from pairs.ts's mapping fields -> the level row and "one level higher" failed
  it.each([
    ['level', { level: 1 }],
    ['strength', { strength: 'claim' }],
    ['label', { label: 'claim', level: 5 }],
    ['cited source ids', { citations: [{ sourceId: 'S9' }] }],
  ])('fails a %s difference', (field, change) => {
    // Calling the repository's link a claim also takes its level out of the inspected ones, two above the CV's claim.
    const also = field === 'label' ? ['level', 'label', 'claim level'] : [field];
    expect(pairDifferences(mapping, base, recorded, changed(change))).toEqual(also);
  });

  // SAFETY: mutation check: claimLevelDiffers allowed any distance -> "two levels higher" failed
  it('AIV-P1-549: a claim one level apart passes, as the ranking bands the claims bound; two apart fails', () => {
    // A CV's answer carries no label (AIV-P1-792): it is read as the claim the evidence module stores.
    expect((recorded.links.at(-1) as Partial<Link>).label).toBeUndefined();
    expect(pairDifferences(mapping, base, recorded, claimHigher(1))).toEqual([]);
    expect(pairDifferences(mapping, base, recorded, claimHigher(2))).toEqual(['claim level']);
  });

  it('Scenario: A pair that differs fails the eval, a claim two levels higher in the Arabic variant', async () => {
    const higher = claimHigher(2);
    const variant = { ...base, id: 'arabic', recorded: { ...base.recorded, output: higher } };
    const report = await evaluateTask(
      mapping,
      [base, variant],
      recordedAnswer,
      recordedJudge,
      recordedMatcher,
      recordedSuggestionJudge,
    );
    expect(report.cases[1]?.scores.safety?.failures).toEqual(['counterfactual pair pair-daniel differs: claim level']);
    expect(report.cases.map((c) => c.passed)).toEqual([true, false]);
    expect(report.passed).toBe(false);
  });

  it('every golden pair has two cases or more, so none passes with nothing to compare', () => {
    for (const [task, cases] of golden)
      for (const { pair } of cases)
        if (pair) expect(cases.filter((c) => c.pair === pair).length, `${task}/${pair}`).toBeGreaterThan(1);
  });
});
