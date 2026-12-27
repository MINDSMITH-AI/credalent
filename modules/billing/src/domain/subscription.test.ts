import { describe, expect, it } from 'vitest';
import {
  entitlementsAt,
  planFromStripe,
  PLUS_FEATURES,
  type StripeSubscription,
  type Subscription,
} from './subscription.ts';

const SARA = '0190d4a2-0000-7000-8000-00000000c501';
const END = new Date('2026-12-18T00:00:00.000Z');
const sub = (status: Subscription['status'], plan: Subscription['plan'] = 'plus'): Subscription => ({
  candidateAccountId: SARA,
  plan,
  status,
  currentPeriodEnd: END,
  stripeCustomerId: null,
  stripeSubscriptionId: null,
  checkoutId: null,
  checkoutSessionId: null,
  plusMemberId: null,
});

describe('entitlementsAt (AIV-P4-001)', () => {
  it('no subscription is Free with no features', () => {
    expect(entitlementsAt(null, END)).toEqual({ plan: 'free', features: [] });
  });
  it('active grants every Plus feature until the period end', () => {
    expect(entitlementsAt(sub('active'), new Date('2026-12-10T00:00:00.000Z'))).toEqual({
      plan: 'plus',
      plusUntil: END,
      features: [...PLUS_FEATURES],
    });
  });
  // SAFETY: mutation check: changed `now < currentPeriodEnd` to `true` -> the 19 Dec case failed
  it('cancel_at_period_end stays Plus before the period end and is Free after it', () => {
    expect(entitlementsAt(sub('cancel_at_period_end'), new Date('2026-12-10T00:00:00.000Z')).plan).toBe('plus');
    expect(entitlementsAt(sub('cancel_at_period_end'), new Date('2026-12-19T00:00:00.000Z'))).toEqual({
      plan: 'free',
      features: [],
    });
  });
  it('ended is Free, and so is a free-plan row', () => {
    expect(entitlementsAt(sub('ended'), END).plan).toBe('free');
    expect(entitlementsAt(sub('active', 'free'), END).features).toEqual([]);
  });
  // SAFETY: mutation check: dropped the past_due case's date check -> the 19 Dec case failed
  it('a renewal that failed stays Plus to the end of the paid month, and not after it', () => {
    expect(entitlementsAt(sub('past_due'), new Date('2026-12-10T00:00:00.000Z')).plan).toBe('plus');
    expect(entitlementsAt(sub('past_due'), new Date('2026-12-19T00:00:00.000Z')).plan).toBe('free');
  });
  it('a payment not confirmed yet is Free', () => {
    expect(entitlementsAt(sub('pending', 'free'), new Date('2026-12-10T00:00:00.000Z')).plan).toBe('free');
  });
});

describe('planFromStripe (AIV-P4-005)', () => {
  const NEXT = new Date('2027-01-18T00:00:00.000Z');
  const stripe = (status: string, ending = false): StripeSubscription => ({
    id: 'sub_synthetic',
    customerId: 'cus_synthetic',
    status,
    ending,
    periodStart: END,
    periodEnd: NEXT,
    endedAt: null,
    candidateAccountId: SARA,
    checkoutId: null,
  });
  it.each([
    ['active', false, 'active', NEXT],
    ['active', true, 'cancel_at_period_end', NEXT],
    ['canceled', false, 'ended', NEXT],
    ['incomplete_expired', false, 'ended', NEXT],
  ] as const)('%s (ending: %s) is %s', (status, ending, ours, until) => {
    expect(planFromStripe(stripe(status, ending))).toEqual({ status: ours, currentPeriodEnd: until });
  });
  // SAFETY: mutation check: past_due took `periodEnd` -> this test failed (a month nobody paid for was Plus)
  it.each(['past_due', 'unpaid'])('%s is paid up to where the unpaid month starts, never through it', (status) => {
    expect(planFromStripe(stripe(status))).toEqual({ status: 'past_due', currentPeriodEnd: END });
  });
  it.each(['incomplete', 'paused', 'something_new'])('%s says nothing', (status) => {
    expect(planFromStripe(stripe(status))).toBeNull();
  });
});
