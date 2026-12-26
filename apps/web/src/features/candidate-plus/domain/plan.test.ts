import type { PlusPlan } from '@credalent/billing';
import { describe, expect, it } from 'vitest';
import { myPlan } from './plan.ts';

const until = new Date('2026-12-18T00:00:00.000Z');
const plan = (over: Partial<PlusPlan>): PlusPlan => ({
  plus: true,
  status: 'active',
  until,
  paid: true,
  pageOpen: false,
  ...over,
});

describe('myPlan (AIV-P4-006)', () => {
  it.each([
    ['paying', {}, 'renews', true],
    ['cancelled, the month still on', { status: 'cancel_at_period_end' }, 'ending', true],
    ['complimentary', { status: 'cancel_at_period_end', paid: false }, 'ending', false],
    ['cancelled, the month over', { status: 'cancel_at_period_end', plus: false }, 'ended', true],
    ['ended by Stripe', { status: 'ended', plus: false }, 'ended', true],
    ['a renewal failed', { status: 'past_due', plus: false }, 'past_due', true],
    ['a payment page was opened', { status: 'pending', plus: false, paid: false }, 'pending', false],
  ] as const)('%s', (_what, over, state, paid) => {
    expect(myPlan(plan(over))).toEqual({ state, until, paid });
  });
  it('is nothing for a candidate who never had Plus', () => {
    expect(myPlan(plan({ status: null, until: null, plus: false, paid: false }))).toBeNull();
  });
});
