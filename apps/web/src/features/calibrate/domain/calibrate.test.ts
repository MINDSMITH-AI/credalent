import type { CalibrationSummary } from '@credalent/assessment';
import { describe, expect, it } from 'vitest';
import {
  agreementOf,
  calibrateData,
  needsReason,
  recordSchema,
  scorersAgree,
  type CalibrateCard,
} from './calibrate.ts';

// AIV-P2-071. Synthetic opaque ids and the synthetic cast only.
const CAL = '0190d4a2-0000-7000-8000-000000007101';
const SARA = '0190d4a2-0000-7000-8000-000000007102';
const RANA = '0190d4a2-0000-7000-8000-000000007103';
const LAYLA = 'user-layla';
const HEAD = 'user-head';

const row = (candidateId: string, rank: number, backedScore: number, claim = false) =>
  ({
    candidateId,
    rank,
    backedScore,
    upperBound: backedScore + 10,
    cited: { competencyId: 'c1', itemId: 'i1', level: 3, claim },
  }) as unknown as CalibrationSummary & object;

const started = (more: Record<string, unknown> = {}) =>
  ({
    status: 'started',
    calibrationId: CAL,
    rubricVersionId: 'v2',
    candidateIds: [SARA, RANA],
    // Out of rank order on purpose: the cards read in rank order.
    rows: [row(RANA, 19, 29), row(SARA, 1, 68)],
    views: [],
    people: [],
    movedTogether: [],
    ...more,
  }) as unknown as CalibrationSummary;

const names = new Map<string, string | null>([
  [SARA, 'Sara Al Qahtani'],
  [RANA, 'Rana Malik'],
]);
const me = { userId: LAYLA, name: 'Layla Haddad' };
const members = new Map([
  [LAYLA, 'Layla Haddad'],
  [HEAD, 'Head of Engineering'],
]);
const data = (summary: CalibrationSummary) =>
  calibrateData('job', summary, me, names, members, (id) => (id === 'c1' ? 'Product judgement' : undefined));

describe('calibrateData', () => {
  it('Scenario: the page for Senior AI Engineer: cards in rank order with name, rank, backed score and the reason line', () => {
    const result = data(started());
    if (result.status !== 'ready') throw new Error('not ready');
    expect(result.cards.map((c) => [c.rank, c.name, c.backedScore, c.reason])).toEqual([
      [1, 'Sara Al Qahtani', 68, { competency: 'Product judgement', level: 3, claim: false }],
      [19, 'Rana Malik', 29, { competency: 'Product judgement', level: 3, claim: false }],
    ]);
  });

  it('a claim stays a claim on the card (AGENTS.md 1.6)', () => {
    const result = data(started({ rows: [row(SARA, 1, 68, true)] }));
    expect(result.status === 'ready' && result.cards[0]?.reason?.claim).toBe(true);
  });

  it('leaves out a competency the approved rubric does not name, never shows its id', () => {
    const result = calibrateData('job', started(), me, names, members, () => undefined);
    expect(result.status === 'ready' && result.cards.map((c) => c.reason)).toEqual([null, null]);
  });

  it("Scenario: agreement from both people: the member's own count, the other person's, and who moved together", () => {
    const result = data(
      started({
        views: [
          {
            userId: LAYLA,
            candidateId: RANA,
            view: 'higher',
            reason: 'Product judgement the CV undersells.',
            origin: 'person',
          },
          { userId: HEAD, candidateId: RANA, view: 'higher', reason: 'Led the pricing launch.', origin: 'person' },
        ],
        people: [
          { userId: LAYLA, agreed: 4, recorded: 6, drafted: 0 },
          { userId: HEAD, agreed: 5, recorded: 6, drafted: 6 },
        ],
        movedTogether: [{ candidateId: RANA, view: 'higher' }],
      }),
    );
    if (result.status !== 'ready') throw new Error('not ready');
    expect(result.mine).toEqual({ name: 'Layla Haddad', agreed: 4, recorded: 6, drafted: 0, of: 2 });
    expect(result.others).toEqual([{ userId: HEAD, name: 'Head of Engineering', agreed: 5, of: 2 }]);
    expect(result.movedTogether).toEqual([{ name: 'Rana Malik', view: 'higher', rank: 19 }]);
    // Each card holds the member's own view and reason, never the other person's.
    expect(result.cards.map((c) => [c.view, c.text])).toEqual([
      [null, ''],
      ['higher', 'Product judgement the CV undersells.'],
    ]);
    // The other person's view sits beside it for "Where scorers differ" (AIV-P1-513), their reason never.
    expect(result.cards.map((c) => c.others)).toEqual([[null], ['higher']]);
  });

  it('awaiting a rubric, or nobody scored: no cards', () => {
    expect(data({ status: 'awaiting_rubric' }).status).toBe('awaitingRubric');
    expect(data({ status: 'not_started', rubricVersionId: 'v2' }).status).toBe('nobody');
    expect(data(started({ rows: [] })).status).toBe('nobody');
  });
});

describe('recordSchema', () => {
  it("takes ids, a view and a reason, and nothing else: the origin is the server action's", () => {
    const ok = { calibrationId: CAL, candidateId: SARA, view: 'higher', reason: 'Shipped it.' };
    expect(recordSchema.safeParse(ok).success).toBe(true);
    expect(recordSchema.safeParse({ ...ok, origin: 'ai_draft' }).success).toBe(false);
    expect(recordSchema.safeParse({ ...ok, view: 'best' }).success).toBe(false);
    expect(recordSchema.safeParse({ ...ok, candidateId: 'rana-malik' }).success).toBe(false);
  });

  it('needsReason: higher and lower only', () => {
    expect([null, 'agree', 'higher', 'lower'].map((v) => needsReason(v as never))).toEqual([false, false, true, true]);
  });
});

const at = (rank: number, view: CalibrateCard['view'], others: CalibrateCard['others']): CalibrateCard => ({
  candidateId: `c${rank}`,
  rank,
  name: `Candidate ${rank}`,
  backedScore: 50,
  reason: null,
  view,
  text: '',
  others,
});

describe('Scenario: Calibrate shows agreement with its basis (AIV-P1-513)', () => {
  // SAFETY: mutation check: agreementOf's `views.every(…)` written `views.some(…)` -> this test failed (Discuss read Agree)
  it('reads each of the six as agree, discuss, one view or none', () => {
    expect(
      [at(1, 'agree', ['agree']), at(2, 'agree', ['higher']), at(3, null, ['lower']), at(4, null, [null])].map(
        agreementOf,
      ),
    ).toEqual(['agree', 'discuss', 'single', 'none']);
  });

  // SAFETY: mutation check: `double.length > 0 ? … : null` replaced by the plain division -> this test failed (NaN, not null)
  it('counts only the double-scored, and has no figure when nobody is', () => {
    const six = [
      at(1, 'agree', ['agree']),
      at(2, 'higher', ['lower']),
      at(3, 'agree', ['higher']),
      at(4, 'agree', [null]),
    ];
    expect(scorersAgree(six)).toMatchObject({
      double: 3,
      percent: 33,
      gap: { card: { rank: 2 }, views: ['higher', 'lower'] },
    });
    expect(scorersAgree([at(1, 'agree', [null]), at(2, null, ['lower'])])).toEqual({
      double: 0,
      percent: null,
      gap: null,
    });
  });

  it('names no gap when everyone agrees, and the higher-ranked on a tie', () => {
    expect(scorersAgree([at(1, 'agree', ['agree'])]).gap).toBeNull();
    expect(scorersAgree([at(5, 'agree', ['higher']), at(2, 'lower', ['agree'])]).gap?.card.rank).toBe(2);
  });
});
