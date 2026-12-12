import { describe, expect, it } from 'vitest';
import { aboveRange, findingsOf, type HistoryView } from './history.ts';

// Tarek Mansour and Karim Nasser (synthetic cast): their Round 1 scorecards.
type Step = Extract<HistoryView[number], { kind: 'interview' }>;
const step = (over: Partial<Step> = {}): Step => ({
  kind: 'interview',
  interviewId: 'i-1',
  at: '2026-12-12T09:00:00.000Z',
  actor: { kind: 'member', name: 'Lina Haddad' },
  round: { round: 1, roundName: null },
  from: 0,
  to: 0,
  fromUpper: 32,
  changes: [],
  ...over,
});
const change = (competencyId: string, rating: Step['changes'][number]['rating'], note: string) => ({
  competencyId,
  name: null,
  from: null,
  to: null,
  rating,
  note,
});

describe('findingsOf (AIV-P1-473)', () => {
  // SAFETY: mutation check: findingsOf kept every rating, not only not_shown -> this test failed (Clearly shown listed as a finding)
  it("gives each competency's Not shown findings with their round and interviewer, and nothing else", () => {
    const history: HistoryView = [
      step({
        changes: [
          change('c-pay', 'not_shown', 'Asked about settlement services; could not describe the design.'),
          change('c-lead', 'clearly_shown', 'Led the 2025 migration.'),
        ],
      }),
      {
        kind: 'assessed',
        at: '2026-12-10T09:00:00.000Z',
        actor: { kind: 'credalent' },
        from: null,
        to: 0,
        cause: null,
      },
    ];
    expect([...findingsOf(history)]).toEqual([
      [
        'c-pay',
        [
          {
            round: { round: 1, roundName: null },
            actor: { kind: 'member', name: 'Lina Haddad' },
            note: 'Asked about settlement services; could not describe the design.',
          },
        ],
      ],
    ]);
    expect(findingsOf(null).size).toBe(0);
  });

  // SAFETY: mutation check: findingsOf kept every Not shown, not only the latest rating per interview -> this test failed
  it("a Not shown the same interview later rated again is no finding; another interview's still is", () => {
    const history: HistoryView = [
      step({ changes: [change('c-pay', 'clearly_shown', 'Walked through the payout design.')] }),
      step({ changes: [change('c-pay', 'not_shown', 'Could not describe the design.')] }),
      step({ interviewId: 'i-2', changes: [change('c-pay', 'not_shown', 'Skipped the question.')] }),
    ];
    expect(
      findingsOf(history)
        .get('c-pay')
        ?.map((f) => f.note),
    ).toEqual(['Skipped the question.']);
  });
});

describe('aboveRange (AIV-P1-472)', () => {
  it('explains a backed score that rose above the earlier "up to"', () => {
    expect(aboveRange(step({ from: 0, to: 51, fromUpper: 24 }))).toEqual({ from: 0, to: 51, upper: 24 });
  });

  it('says nothing within the range, or when the earlier range was not audited', () => {
    expect(aboveRange(step({ from: 0, to: 24, fromUpper: 24 }))).toBeNull();
    expect(aboveRange(step({ from: 0, to: 51, fromUpper: null }))).toBeNull();
  });
});
