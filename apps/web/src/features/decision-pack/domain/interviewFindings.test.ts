import { describe, expect, it } from 'vitest';
import { countsInterview, shownInInterview, withInterviews, interviewFindings } from './interviewFindings.ts';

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

const change = (from: string | null, to: string | null) => ({ changes: [{ competencyId: 'c1', from, to }] });

describe('countsInterview', () => {
  const [joined, later] = [new Date('2026-12-01T09:00:00.000Z'), new Date('2026-12-02T09:00:00.000Z')];
  const step = (over: object) => ({ kind: 'interview', at: joined, from: 40, to: 40, changes: [], ...over }) as never;
  it.each([
    ['a rating that changed nothing (Partly shown)', step(change('medium', 'medium')), false],
    ['one that moved the score', step({ to: 55 }), true],
    ['one that moved a strength at the same score', step(change('strong', 'claim')), true],
    ['one submitted after they joined', step({ at: later, to: 55 }), false],
    ['a re-assessment', step({ kind: 'assessed', to: 55 }), false],
  ])('%s: %s', (_case, only, counted) => {
    expect(countsInterview([only], joined)).toBe(counted);
  });
});

const partly = (competencyId: string) => ({ competencyId, rating: 'partly_shown' as const });

// AIV-P1-801, R31: a Partly shown moves no score, so the history never holds it and the client's page left it out.
describe('a rating of Partly shown', () => {
  const asked = new Map([
    ['c1', 'Stakeholder communication'],
    ['c2', 'User stories'],
  ]);
  const rounds = new Map([['i1', { round: 1, roundName: null }]]);
  it('is a finding from the scorecard, in its round; an interview not of these people, or an unknown competency, is not', () => {
    expect(
      interviewFindings([], asked, rounds, {
        i1: [partly('c1'), partly('gone')],
        other: [partly('c2')],
      }),
    ).toEqual([{ round: 1, roundName: null, competency: 'Stakeholder communication', rating: 'partly_shown' }]);
  });

  it('gives way to the same interview’s rating in the history', () => {
    const step = {
      kind: 'interview' as const,
      at: new Date('2026-12-01T08:00:00.000Z'),
      actorId: null,
      interviewId: 'i1',
      from: 50,
      to: 55,
      fromUpper: null,
      changes: [{ competencyId: 'c1', from: null, to: null, rating: 'clearly_shown' as const, note: null }],
    };
    expect(interviewFindings([step], asked, rounds, { i1: [partly('c1')] }).map((f) => f.rating)).toEqual([
      'clearly_shown',
    ]);
  });
});
