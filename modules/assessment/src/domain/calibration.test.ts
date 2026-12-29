import { describe, expect, it } from 'vitest';
import {
  agreement,
  agreementByMonth,
  chooseSix,
  REASON_MAX,
  viewInput,
  type Ranked,
  type RecordedView,
  type View,
} from './calibration.ts';

// AIV-P2-070: which six are calibrated, the reason rule, and the agreement counts.
const id = (n: number) => `0190d4a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
// A ranked row whose claim range ("up to" minus backed) is `range`.
const row = (rank: number, backedScore: number, range: number): Ranked => ({
  candidateId: id(rank),
  rank,
  backedScore,
  upperBound: backedScore + range,
});

// "Senior AI Engineer" on rubric version 2, as the Calibrate artboard ranks it: #1 Sara Al Qahtani, #2 Arjun Menon,
// #3 Huda Al Mansoori, #4 Daniel Novak, #6 Omar Al Suwaidi (the widest range in 5 to 10) and #19 Rana Malik (the widest
// below 10). The demo seed assesses four people on that job, so this synthetic ranking stands in for its nineteen.
const SENIOR_AI_ENGINEER = [
  row(1, 75, 25),
  row(2, 70, 15),
  row(3, 70, 30),
  row(4, 55, 20),
  row(5, 50, 5),
  row(6, 38, 22),
  row(7, 37, 10),
  row(8, 36, 12),
  row(9, 35, 8),
  row(10, 34, 21),
  ...[11, 12, 13, 14, 15, 16, 17, 18].map((rank) => row(rank, 44 - rank, 10)),
  row(19, 25, 25),
];

describe('Scenario: The six candidates for Senior AI Engineer', () => {
  it('are #1 to #4, #6 and #19', () => {
    expect(chooseSix(SENIOR_AI_ENGINEER)).toEqual([1, 2, 3, 4, 6, 19].map(id));
  });

  it('whatever order the rows arrive in', () => {
    expect(chooseSix(SENIOR_AI_ENGINEER.toReversed())).toEqual([1, 2, 3, 4, 6, 19].map(id));
  });

  it('a tie on the widest range goes to the higher rank, in both picks', () => {
    const ranges = [9, 9, 3, 3, 3, 3, 7, 7];
    const tied = [...SENIOR_AI_ENGINEER.slice(0, 4), ...ranges.map((range, i) => row(i + 5, 40 - i, range))];
    expect(chooseSix(tied)).toEqual([1, 2, 3, 4, 5, 11].map(id));
  });

  it('fewer than six assessed: everyone assessed; one assessed: that one; none: none', () => {
    expect(chooseSix(SENIOR_AI_ENGINEER.slice(0, 5))).toEqual([1, 2, 3, 4, 5].map(id));
    expect(chooseSix([row(1, 10, 0)])).toEqual([id(1)]);
    expect(chooseSix([])).toEqual([]);
  });

  it('six to ten assessed: the two widest of ranks 5 to 10', () => {
    expect(chooseSix(SENIOR_AI_ENGINEER.slice(0, 6))).toEqual([1, 2, 3, 4, 5, 6].map(id));
    expect(chooseSix(SENIOR_AI_ENGINEER.slice(0, 10))).toEqual([1, 2, 3, 4, 6, 10].map(id));
  });
});

const input = (view: string, reason?: string | null) =>
  viewInput.safeParse({ calibrationId: id(100), candidateId: id(19), view, reason });

describe('Scenario: A disagreement needs a reason', () => {
  // SAFETY: mutation check: removed the reason_required refine -> this test failed
  it('"higher" or "lower" with no reason, or only spaces, is refused, naming the field and never the words', () => {
    for (const [view, reason] of [
      ['higher', undefined],
      ['lower', null],
      ['higher', '   '],
    ] as const) {
      const parsed = input(view, reason);
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues.map((i) => [i.path, i.message])).toEqual([[['reason'], 'reason_required']]);
    }
  });

  // AIV-P2-142: the origin is never the caller's word; a draft's seal may come with the view, and the server decides.
  it('takes a draft seal and refuses an origin', () => {
    const view = { calibrationId: id(100), candidateId: id(19), view: 'agree' };
    expect(viewInput.safeParse({ ...view, draft: 'c2VhbA' }).data?.draft).toBe('c2VhbA');
    expect(viewInput.safeParse({ ...view, origin: 'ai_draft' }).success).toBe(false);
  });

  it('"agree" takes no reason; a reason is trimmed and at most REASON_MAX characters', () => {
    expect(input('agree').data?.reason).toBeNull();
    expect(input('agree', 'Fine').success).toBe(false);
    expect(input('higher', '  Led a product decision.  ').data?.reason).toBe('Led a product decision.');
    expect(input('lower', 'x'.repeat(REASON_MAX + 1)).success).toBe(false);
    expect(input('sideways', 'x').success).toBe(false);
  });

  it('a refused reason is not in the error text', () => {
    const reason = `Led a product decision with clear results the CV undersells ${'x'.repeat(REASON_MAX)}`;
    expect(
      viewInput.safeParse({ calibrationId: id(100), candidateId: id(19), view: 'higher', reason }).error?.message,
    ).not.toContain('Led a product decision');
  });
});

describe('Scenario: Agreement counts per person', () => {
  const LAYLA = id(0xa1);
  const HEAD = id(0xa2);
  const six = [1, 2, 3, 4, 6, 19].map(id);
  const reason = 'Led a product decision with clear results the CV undersells';
  const views = (userId: string, disagree: Record<number, 'higher' | 'lower'>): RecordedView[] =>
    six.map((candidateId, i) => {
      const view = disagree[i] ?? 'agree';
      return { userId, candidateId, view, reason: view === 'agree' ? null : reason, origin: 'person' as const };
    });

  it('Layla Haddad 4 of 6, the Head of Engineering 5 of 6, and Rana Malik moved higher by both', () => {
    const all = [...views(LAYLA, { 1: 'lower', 5: 'higher' }), ...views(HEAD, { 5: 'higher' })];
    expect(agreement(six, all)).toEqual({
      people: [
        { userId: LAYLA, agreed: 4, recorded: 6, drafted: 0 },
        { userId: HEAD, agreed: 5, recorded: 6, drafted: 0 },
      ],
      movedTogether: [{ candidateId: id(19), view: 'higher' }],
    });
  });

  it('one person moving a candidate, or two moving them opposite ways, is not moved together', () => {
    const all = [...views(LAYLA, { 0: 'higher', 2: 'lower' }), ...views(HEAD, { 2: 'higher' }).slice(0, 3)];
    expect(agreement(six, all).movedTogether).toEqual([]);
    expect(agreement(six, all).people).toEqual([
      { userId: LAYLA, agreed: 4, recorded: 6, drafted: 0 },
      { userId: HEAD, agreed: 2, recorded: 3, drafted: 0 },
    ]);
  });

  it('"4 of 6 agreed · 6 drafted by AI": AI-drafted views confirmed unchanged are counted per person', () => {
    const drafted = views(LAYLA, { 1: 'lower', 5: 'higher' }).map((v) => ({ ...v, origin: 'ai_draft' as const }));
    const edited = views(HEAD, { 5: 'higher' }).map((v, i) => ({
      ...v,
      origin: i < 2 ? ('ai_draft' as const) : v.origin,
    }));
    expect(agreement(six, [...drafted, ...edited]).people).toEqual([
      { userId: LAYLA, agreed: 4, recorded: 6, drafted: 6 },
      { userId: HEAD, agreed: 5, recorded: 6, drafted: 2 },
    ]);
  });

  it('no views: nobody listed, nothing moved', () => {
    expect(agreement(six, [])).toEqual({ people: [], movedTogether: [] });
  });
});

const recorded = (view: View, when: string) => ({ view, recordedAt: new Date(when) });

describe('agreementByMonth (AIV-P5-024)', () => {
  it('counts "agree" among all views, by the Gulf month each was recorded in', () => {
    expect(
      agreementByMonth([
        recorded('agree', '2026-11-03T09:00:00Z'),
        recorded('higher', '2026-11-04T09:00:00Z'),
        recorded('lower', '2026-11-05T09:00:00Z'),
        // 20:00 UTC on 30 November is 1 December in the Gulf.
        recorded('agree', '2026-11-30T20:00:00Z'),
      ]),
    ).toEqual([
      { month: '2026-11', views: 3, agreed: 1 },
      { month: '2026-12', views: 1, agreed: 1 },
    ]);
    expect(agreementByMonth([])).toEqual([]);
  });
});
