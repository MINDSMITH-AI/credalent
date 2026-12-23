import { describe, expect, it } from 'vitest';
import { canExtend, effectiveStatus, extendedTrialEnd, trialEnded } from './trial.ts';

const at = (day: string) => new Date(`${day}T23:00:00.000Z`);

describe('a trial', () => {
  it('is on through its end day and has ended the day after', () => {
    expect(trialEnded('2026-12-10', at('2026-12-10'))).toBe(false);
    expect(trialEnded('2026-12-10', at('2026-12-11'))).toBe(true);
    expect(trialEnded(null, at('2027-01-01'))).toBe(false);
  });

  it('pauses only an active workspace: a suspended one stays suspended', () => {
    const ended = { trialEndsOn: '2026-12-10' };
    expect(effectiveStatus({ status: 'active', ...ended }, at('2026-12-11'))).toBe('trial_ended');
    expect(effectiveStatus({ status: 'suspended', ...ended }, at('2026-12-11'))).toBe('suspended');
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
