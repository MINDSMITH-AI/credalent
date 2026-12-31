import { describe, expect, it } from 'vitest';
import { shownInInterview, withInterviews } from './interviewFindings.ts';

// AIV-P1-785: which statements name an interview as their source. Synthetic ids only.
const names = new Map([
  ['c1', 'Cost'],
  ['c2', 'Cost, reliability'],
  ['c3', 'Retrieval'],
]);
const roundOf = new Map([
  ['r1', { round: 1, roundName: null }],
  ['r2', { round: 2, roundName: null }],
]);
const proven = (competencyId: string, ...itemIds: string[]) =>
  ({ competencyId, proven: { level: 3, itemIds } }) as unknown as Parameters<typeof shownInInterview>[0][number];

describe('shownInInterview', () => {
  // SAFETY: mutation check: dropped the work condition -> this test failed (Retrieval read as the interview's)
  it('is a level interviews alone back, by the latest round; with any inspected work it is not', () => {
    const rows = [proven('c1', 'r1', 'note', 'r2'), proven('c2', 'work'), proven('c3', 'work', 'r2')];
    expect(shownInInterview(rows, names, roundOf, new Set(['work']))).toEqual(
      new Map([['Cost', { round: 2, roundName: null }]]),
    );
  });
});

const statement = (text: string, quote: string) => ({
  text,
  citations: [{ itemId: null, label: 'Assessment', quote, claim: false }],
});

describe('withInterviews', () => {
  it('names the interview for a line of the facts about that competency, never for one that only mentions it', () => {
    const [own] = [statement('Cost is clear.', 'Cost, 20% of the weight, needs level 3')];
    const summary = {
      strengths: [
        own,
        statement('Cost, reliability holds.', 'Cost, reliability, 30% of the weight'),
        statement('Cost and more.', 'A mandatory competency is short of the need: Cost, Retrieval.'),
      ],
      risks: [],
      round1: null,
      recommendation: { action: 'hold' as const, focus: null, citations: [] },
    };
    const labelled = withInterviews(summary, new Map([['Cost', 'Round 2 interview']]), names.values());
    expect(labelled.strengths.map((s) => s.citations.map((c) => c.label))).toEqual([
      ['Round 2 interview'],
      ['Assessment'],
      ['Assessment'],
    ]);
  });
});
