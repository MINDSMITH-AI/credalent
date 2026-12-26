import { createHmac } from 'node:crypto';
import { inspect } from 'node:util';
import type { Stripe } from 'stripe';
import { describe, expect, it } from 'vitest';
import { InvalidSignature } from '../application/plusPayments.ts';
import { PLUS_PRICE } from '../domain/subscription.ts';
import { checkoutParams, stripeGateway, toSubscription } from './stripeGateway.ts';

const SARA = '0190d4a2-0000-7000-8000-00000000c501';
const CHECKOUT = '0190d4a2-0000-7000-8000-00000000d001';
// Made up for this test and used by nothing.
const SECRET = 'synthetic-signing-secret';
const page = { productName: 'Credalent Plus', paidUrl: 'https://c.example/paid', backUrl: 'https://c.example/back' };
const gateway = stripeGateway({ secretKey: 'synthetic', webhookSecret: SECRET, page: async () => page });

/** Signed as Stripe documents it: HMAC SHA-256 of "<time>.<raw body>". */
const sign = (body: string, at = Date.now(), secret = SECRET) => {
  const t = Math.floor(at / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
};
const event = (type: string, object: unknown) =>
  JSON.stringify({ id: 'evt_test_001', object: 'event', type, data: { object } });
const paid = event('invoice.paid', { id: 'in_1', parent: { subscription_details: { subscription: 'sub_1' } } });
const read = (body: string) => gateway.verify(body, sign(body));

describe('the webhook signature (AIV-P4-005)', () => {
  it('a body Stripe signed is read', () => {
    expect(read(paid)).toEqual({ id: 'evt_test_001', type: 'invoice.paid', subscriptionId: 'sub_1' });
  });
  // SAFETY: mutation check: replaced constructEvent with JSON.parse(rawBody) -> all four cases failed (none threw)
  it.each([
    ['no signature', paid, ''],
    ['a body changed after signing', paid.replace('sub_1', 'sub_2'), sign(paid)],
    ['a signature made with another secret', paid, sign(paid, Date.now(), 'another-secret')],
    ['a signature older than the tolerance', paid, sign(paid, Date.now() - 6 * 60_000)],
  ])('%s is refused', (_what, body, signature) => {
    expect(() => gateway.verify(body, signature)).toThrow(InvalidSignature);
  });
  // SAFETY: mutation check: parsed the body before the signature check -> this test failed (a SyntaxError)
  it('an unsigned body is refused without being parsed, and the refusal does not carry it', () => {
    let refusal: unknown;
    try {
      gateway.verify('{not json', 't=1,v1=00');
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(InvalidSignature);
    expect(inspect(refusal)).not.toContain('not json');
  });
});

describe('the subscription an event is about', () => {
  it.each([
    ['checkout.session.completed', { mode: 'subscription', subscription: 'sub_1' }, 'sub_1'],
    // A workspace invoice paid by card (AIV-P5-051) is not Plus.
    ['checkout.session.completed', { mode: 'payment', subscription: null }, null],
    ['invoice.paid', { subscription: 'sub_1' }, 'sub_1'], // API versions before 2025-03-31
    ['invoice.payment_failed', { parent: { subscription_details: { subscription: 'sub_1' } } }, 'sub_1'],
    ['invoice.paid', { parent: null }, null],
    ['customer.subscription.updated', { id: 'sub_1' }, 'sub_1'],
    ['customer.subscription.deleted', { id: 'sub_1' }, 'sub_1'],
    ['charge.dispute.created', { id: 'dp_1' }, null],
  ])('%s %j is about %s', (type, object, subscriptionId) => {
    expect(read(event(type, object)).subscriptionId).toBe(subscriptionId);
  });
});

describe('what Stripe is asked to charge (AIV-P4-004)', () => {
  const ask = checkoutParams({ checkoutId: CHECKOUT, candidateAccountId: SARA, stripeCustomerId: null }, page);
  it('is billing’s own price, AED 49 every month', () => {
    expect(PLUS_PRICE).toEqual({ amountMinor: 4900, currency: 'AED', every: 'month' });
    expect(ask).toMatchObject({
      mode: 'subscription',
      line_items: [
        { quantity: 1, price_data: { currency: 'aed', unit_amount: 4900, recurring: { interval: 'month' } } },
      ],
    });
  });
  it('carries opaque ids only: no email, no name', () => {
    expect(ask.subscription_data?.metadata).toEqual({ candidate_account_id: SARA, checkout_id: CHECKOUT });
    expect(ask).not.toHaveProperty('customer_email');
    expect(JSON.stringify(ask)).not.toContain('@');
  });
  it('uses the Stripe customer the account already has', () => {
    const again = checkoutParams({ checkoutId: CHECKOUT, candidateAccountId: SARA, stripeCustomerId: 'cus_1' }, page);
    expect(again.customer).toBe('cus_1');
  });
});

const stripe = (over: object = {}) =>
  ({
    id: 'sub_1',
    customer: 'cus_1',
    status: 'active',
    cancel_at_period_end: false,
    cancel_at: null,
    ended_at: null,
    items: { data: [{ current_period_start: 1_000, current_period_end: 2_000 }] },
    metadata: { candidate_account_id: SARA, checkout_id: CHECKOUT },
    ...over,
  }) as unknown as Stripe.Subscription;

describe('toSubscription', () => {
  it('reads the paid period and our ids', () => {
    expect(toSubscription(stripe())).toEqual({
      id: 'sub_1',
      customerId: 'cus_1',
      status: 'active',
      ending: false,
      periodStart: new Date(1_000_000),
      periodEnd: new Date(2_000_000),
      endedAt: null,
      candidateAccountId: SARA,
      checkoutId: CHECKOUT,
    });
  });
  it('one that ends on a set day is ending, on that day', () => {
    expect(toSubscription(stripe({ cancel_at: 1_500 }))).toMatchObject({
      ending: true,
      periodEnd: new Date(1_500_000),
    });
  });
  it('one Credalent did not make has no account', () => {
    expect(toSubscription(stripe({ metadata: { candidate_account_id: 'someone' } })).candidateAccountId).toBeNull();
  });
});
