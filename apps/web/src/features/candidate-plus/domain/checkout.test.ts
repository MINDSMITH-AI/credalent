import type { PlusPlan } from '@credalent/billing';
import { describe, expect, it } from 'vitest';
import { checkoutStep } from './checkout.ts';

const until = new Date('2027-01-18T00:00:00.000Z');
const none: PlusPlan = { plus: false, status: null, until: null, paid: false, pageOpen: false };
const pending: PlusPlan = { plus: false, status: 'pending', until, paid: false, pageOpen: true };
const member: PlusPlan = { plus: true, status: 'active', until, paid: true, pageOpen: false };

describe('checkoutStep (AIV-P4-004)', () => {
  it.each([
    ['nobody has paid', none, false, 'order'],
    // SAFETY: mutation check: `back` alone answered 'paid' -> this case failed
    ['the address says paid and nothing was opened', none, true, 'order'],
    ['back from Stripe, no event yet', pending, true, 'confirming'],
    ['left Stripe without paying', pending, false, 'order'],
    ['the event came', member, true, 'paid'],
    ['already a member', member, false, 'already_plus'],
    ['complimentary Plus, never paid', { ...member, paid: false }, true, 'already_plus'],
    ['the renewal failed, the month still on', { ...member, status: 'past_due' }, false, 'past_due'],
    ['the renewal failed, the month over', { ...member, plus: false, status: 'past_due' }, false, 'past_due'],
    // The first purchase's address, kept in a tab: a renewal that failed later is still there to pay.
    ['the renewal failed, at the old paid address', { ...member, plus: false, status: 'past_due' }, true, 'past_due'],
    ['Plus ended', { ...member, plus: false, status: 'ended' }, false, 'order'],
  ] as const)('%s', (_what, plan, back, step) => {
    expect(checkoutStep(plan, { back, available: true })).toBe(step);
  });
  it('cannot be bought where Stripe is not set up', () => {
    expect(checkoutStep(none, { back: false, available: false })).toBe('unavailable');
  });
});
