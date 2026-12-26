import type { PlusPlan } from '@credalent/billing';
import { describe, expect, it } from 'vitest';
import { myPlan } from './plan.ts';

const until = new Date('2026-12-18T00:00:00.000Z');
const plan = (over: Partial<PlusPlan>): PlusPlan => ({ plus: true, status: 'active', until, paid: true, ...over });

describe('myPlan (AIV-P4-006)', () => {
  it.each([
    ['paying', {}, 'renews', false],
    ['cancelled, the month still on', { status: 'cancel_at_period_end' }, 'ending', true],
    ['complimentary', { status: 'cancel_at_period_end', paid: false }, 'ending', false],
    ['cancelled, the month over', { status: 'cancel_at_period_end', plus: false }, 'ended', false],
    ['ended by Stripe', { status: 'ended', plus: false }, 'ended', false],
    ['a renewal failed', { status: 'past_due', plus: false }, 'past_due', false],
  ] as const)('%s', (_what, over, state, resumable) => {
    expect(myPlan(plan(over))).toEqual({ state, until, resumable });
  });
  it('is nothing for a candidate who never had Plus', () => {
    expect(myPlan(plan({ status: null, until: null, plus: false, paid: false }))).toBeNull();
    expect(myPlan(plan({ status: 'pending', plus: false, paid: false }))).toBeNull();
  });
});
