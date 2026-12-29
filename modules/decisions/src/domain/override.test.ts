import { describe, expect, it } from 'vitest';
import { overriddenByMonth, type DecidedMember } from './override.ts';

const member = (
  decision: DecidedMember['decision'],
  backedScore: number,
  upperBound = backedScore,
  packId = 'p1',
  decidedAt = '2026-12-02T09:00:00Z',
): DecidedMember => ({ packId, decision, backedScore, upperBound, decidedAt: new Date(decidedAt) });

const overridden = (...members: DecidedMember[]) => overriddenByMonth(members)[0]?.overridden;

describe('overriddenByMonth (AIV-P5-024)', () => {
  it('counts an advance over a higher-ranked member who was held or not advanced', () => {
    expect(overriddenByMonth([member('do_not_advance', 70), member('advance', 40), member('hold', 30)])).toEqual([
      { month: '2026-12', decisions: 3, overridden: 1 },
    ]);
    expect(overridden(member('hold', 70), member('advance', 40))).toBe(1);
  });

  it('counts no override when the advanced ones are the highest, or everyone advanced', () => {
    expect(overridden(member('advance', 70), member('do_not_advance', 40))).toBe(0);
    expect(overridden(member('advance', 70), member('advance', 40))).toBe(0);
    expect(overridden(member('do_not_advance', 70), member('do_not_advance', 40))).toBe(0);
  });

  it('orders equal backed scores by "up to", and treats two members with nothing backed as tied', () => {
    expect(overridden(member('hold', 40, 80), member('advance', 40, 60))).toBe(1);
    expect(overridden(member('hold', 0, 80), member('advance', 0, 10))).toBe(0);
    expect(overridden(member('hold', 40, 60), member('advance', 40, 60))).toBe(0);
  });

  it('compares members of the same pack only, and counts each decision in its Gulf month', () => {
    expect(
      overriddenByMonth([
        member('do_not_advance', 90, 90, 'p1'),
        member('advance', 10, 10, 'p2', '2026-11-30T20:00:00Z'),
        member('advance', 10, 10, 'p2', '2026-11-30T19:00:00Z'),
      ]),
    ).toEqual([
      { month: '2026-12', decisions: 2, overridden: 0 },
      { month: '2026-11', decisions: 1, overridden: 0 },
    ]);
  });
});
