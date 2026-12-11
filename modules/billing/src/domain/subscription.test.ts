import { describe, expect, it } from 'vitest';
import { entitlementsAt, PLUS_FEATURES, type Subscription } from './subscription.ts';

const SARA = '0190d4a2-0000-7000-8000-00000000c501';
const END = new Date('2026-12-18T00:00:00.000Z');
const sub = (status: Subscription['status'], plan: Subscription['plan'] = 'plus'): Subscription => ({
  candidateAccountId: SARA,
  plan,
  status,
  currentPeriodEnd: END,
  stripeCustomerId: null,
  stripeSubscriptionId: null,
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
});
