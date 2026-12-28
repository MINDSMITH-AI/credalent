import { describe, expect, it } from 'vitest';
import { canExtend, extendedTrialEnd, trialEnded, newTrialEnd, trialDaysLeft } from './trial.ts';
import { listedStatus } from './workspace.ts';

const at = (day: string) => new Date(`${day}T23:00:00.000Z`);

describe('a trial', () => {
  it('is on through its end day and has ended the day after', () => {
    expect(trialEnded('2026-12-10', at('2026-12-10'))).toBe(false);
    expect(trialEnded('2026-12-10', at('2026-12-11'))).toBe(true);
    expect(trialEnded(null, at('2027-01-01'))).toBe(false);
  });

  it('extends from the end day, or from today once it has ended', () => {
    expect(extendedTrialEnd('2026-12-10', 14, at('2026-12-01'))).toBe('2026-12-24');
    expect(extendedTrialEnd('2026-12-10', 7, at('2027-01-01'))).toBe('2027-01-08');
  });

  it.each([
    [0, 14, true],
    [16, 14, true],
    [21, 14, false],
    [30, 7, false],
  ])('with %i extra days used, %i more is allowed: %s', (used, days, allowed) => {
    expect(canExtend(used, days)).toBe(allowed);
  });
});

describe('what the console lists a workspace as', () => {
  it('counts an active workspace whose trial ended as that; a suspended one stays suspended', () => {
    expect(listedStatus({ status: 'active', trialEnded: true })).toBe('trial_ended');
    expect(listedStatus({ status: 'active', trialEnded: false })).toBe('active');
    expect(listedStatus({ status: 'suspended', trialEnded: true })).toBe('suspended');
  });
});

// AIV-P5-056
describe('a trial an operator starts', () => {
  it('ends 14 UTC days after today, whatever the hour, and counts the days left', () => {
    const end = newTrialEnd(new Date('2026-12-01T23:30:00Z'));
    expect(end).toBe('2026-12-15');
    expect(trialDaysLeft(end, new Date('2026-12-01T00:10:00Z'))).toBe(14);
    expect(trialDaysLeft(end, new Date('2026-12-15T23:00:00Z'))).toBe(0);
    expect(trialDaysLeft(end, new Date('2026-12-16T00:00:00Z'))).toBe(-1);
  });
});
