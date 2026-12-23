import { describe, expect, it } from 'vitest';
import { addOnsHeld, pendingChange, renewalAfter, termsOn, type Change } from './subscriptionChange.ts';

describe('renewalAfter', () => {
  it.each([
    ['2026-11-01', 'monthly', '2026-11-20', '2026-12-01'],
    ['2026-11-01', 'monthly', '2026-12-01', '2027-01-01'], // on the renewal day, the next one
    ['2027-01-31', 'monthly', '2027-02-01', '2027-02-28'],
    ['2027-01-31', 'monthly', '2027-03-01', '2027-03-31'], // back to the 31st after a short month
    ['2026-11-01', 'yearly', '2026-11-20', '2027-11-01'],
    ['2028-02-29', 'yearly', '2028-03-01', '2029-02-28'],
    ['2026-12-01', 'monthly', '2026-11-20', '2026-12-01'], // not started yet
  ] as const)('a subscription from %s, %s, renews after %s on %s', (startsOn, period, today, expected) => {
    expect(renewalAfter(startsOn, period, today)).toBe(expected);
  });
});

describe('termsOn and pendingChange', () => {
  const base = { planId: 'team', members: 10 };
  const atRenewal: Change = { planId: 'business', members: 25, effectiveOn: '2026-12-01', recordedOn: '2026-11-20' };
  const now: Change = { planId: 'team', members: 12, effectiveOn: '2026-11-25', recordedOn: '2026-11-25' };

  it('a change at the next renewal applies from that day by being read, with no job', () => {
    expect(termsOn(base, [atRenewal], '2026-11-30')).toEqual(base);
    expect(termsOn(base, [atRenewal], '2026-12-01')).toEqual({ planId: 'business', members: 25 });
    expect(pendingChange(base, [atRenewal], '2026-11-30')).toEqual(atRenewal);
    expect(pendingChange(base, [atRenewal], '2026-12-01')).toBeNull();
  });

  it('the newest recorded change that has started wins, so a later "now" supersedes one still to come', () => {
    expect(termsOn(base, [atRenewal, now], '2026-12-01')).toEqual({ planId: 'team', members: 12 });
    expect(pendingChange(base, [atRenewal, now], '2026-11-25')).toBeNull();
  });

  it('a change back to today’s terms cancels the one still to come, and leaves nothing pending', () => {
    const cancel: Change = { ...base, effectiveOn: '2026-12-01', recordedOn: '2026-11-21' };
    expect(pendingChange(base, [atRenewal, cancel], '2026-11-21')).toBeNull();
    expect(termsOn(base, [atRenewal, cancel], '2026-12-01')).toEqual(base);
  });
});

const offers = (planId: string) => planId === 'team';
const to = (planId: string, effectiveOn: string, recordedOn = effectiveOn): Change => ({
  planId,
  members: 10,
  effectiveOn,
  recordedOn,
});

describe('addOnsHeld', () => {
  // SAFETY: mutation check: kept only the last applied change in addOnsHeld -> this test failed
  it('an add-on a change dropped stays dropped when the workspace moves back', () => {
    const changes = [to('business', '2026-11-20'), to('team', '2026-11-20')];
    expect(addOnsHeld(['interviews.live'], changes, '2026-11-20', offers)).toEqual([]);
  });

  it('a change replaced before its day came never dropped it', () => {
    const changes = [to('business', '2026-12-01', '2026-11-20'), to('team', '2026-12-01', '2026-11-21')];
    expect(addOnsHeld(['interviews.live'], changes, '2026-12-01', offers)).toEqual(['interviews.live']);
  });
});
