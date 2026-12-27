import { createHmac } from 'node:crypto';
import { inspect } from 'node:util';
import { Stripe } from 'stripe';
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

const stripeSubscription = (over: object = {}) =>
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
    expect(toSubscription(stripeSubscription())).toEqual({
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
    expect(toSubscription(stripeSubscription({ cancel_at: 1_500 }))).toMatchObject({
      ending: true,
      periodEnd: new Date(1_500_000),
    });
  });
  it('one Credalent did not make has no account', () => {
    expect(
      toSubscription(stripeSubscription({ metadata: { candidate_account_id: 'someone' } })).candidateAccountId,
    ).toBeNull();
  });
});

/** The adapter over a Stripe that answers from `answers` ("METHOD /path"), and what it was asked, in order. */
function overHttp(answers: Record<string, object>, ok = 200) {
  const asked: string[] = [];
  const http = Stripe.createFetchHttpClient((async (input: URL | string, init?: RequestInit) => {
    const { pathname, search } = new URL(String(input));
    const key = `${init?.method} ${pathname}${search}`;
    const body = decodeURIComponent(String(init?.body ?? ''));
    asked.push(body ? `${key} ${body}` : key);
    const answer = answers[key];
    return Response.json(
      answer ?? { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'no answer' } },
      {
        status: answer ? ok : 404,
      },
    );
  }) as typeof fetch);
  return {
    asked,
    stripe: stripeGateway({ secretKey: 'synthetic', webhookSecret: SECRET, page: async () => page, http }),
  };
}
const SUB = '/v1/subscriptions/sub_1';

describe('the calls to Stripe', () => {
  it('opens a card-only page and answers its address', async () => {
    const { stripe, asked } = overHttp({ 'POST /v1/checkout/sessions': { id: 'cs_1', url: 'https://pay.example/1' } });
    expect(
      await stripe.openCheckout({ checkoutId: CHECKOUT, candidateAccountId: SARA, stripeCustomerId: null }),
    ).toEqual({ id: 'cs_1', url: 'https://pay.example/1' });
    expect(asked[0]).toContain('allowed_payment_method_types[0]=card');
    expect(asked[0]).toContain('line_items[0][price_data][unit_amount]=4900');
  });
  it.each([
    [{ status: 'open', hosted_invoice_url: 'https://pay.example/i' }, { url: 'https://pay.example/i' }],
    [{ status: 'paid' }, 'paid'],
    [{ status: 'void' }, null],
    [null, null],
  ])('an unpaid renewal whose invoice is %j answers %j', async (invoice, answer) => {
    const { stripe, asked } = overHttp({ [`POST ${SUB}`]: { id: 'sub_1', latest_invoice: invoice } });
    expect(await stripe.unpaidInvoice('sub_1')).toEqual(answer);
    expect(asked[0]).toContain('payment_settings[save_default_payment_method]=on_subscription');
  });

  // SAFETY: mutation check: dropped the voiding and the draft's update from `end` -> the first four cases failed
  it.each([
    [
      'past_due',
      ['in_1', 'in_2'],
      [],
      [],
      [`DELETE ${SUB}`, 'POST /v1/invoices/in_1/void', 'POST /v1/invoices/in_2/void'],
    ],
    ['canceled', [], ['in_1'], [], ['POST /v1/invoices/in_1/void']],
    ['active', [], [], [['in_3', true]], [`DELETE ${SUB}`, 'POST /v1/invoices/in_3 auto_advance=false']],
    ['canceled', ['in_1'], [], [], ['POST /v1/invoices/in_1/void']],
    ['canceled', [], [], [['in_3', false]], []],
  ] as [string, string[], string[], [string, boolean][], string[]][])(
    'ends a subscription that is %s and stops its unpaid invoices: open %j, uncollectible %j, draft %j',
    async (status, open, givenUp, drafts, changes) => {
      const list = '/v1/invoices?subscription=sub_1&status=';
      const { stripe, asked } = overHttp({
        [`GET ${SUB}`]: stripeSubscription({ status }),
        [`DELETE ${SUB}`]: stripeSubscription({ status: 'canceled', ended_at: 1_500 }),
        [`GET ${list}open&limit=100`]: { data: open.map((id) => ({ id })) },
        [`GET ${list}uncollectible&limit=100`]: { data: givenUp.map((id) => ({ id })) },
        [`GET ${list}draft&limit=100`]: { data: drafts.map(([id, auto_advance]) => ({ id, auto_advance })) },
        'POST /v1/invoices/in_1/void': {},
        'POST /v1/invoices/in_2/void': {},
        'POST /v1/invoices/in_3': {},
      });
      expect((await stripe.end('sub_1')).status).toBe('canceled');
      expect(asked.filter((a) => !a.startsWith('GET'))).toEqual(changes);
    },
  );

  it('deletes a customer, and one already deleted is done (AIV-P4-029)', async () => {
    const { stripe, asked } = overHttp({ 'DELETE /v1/customers/cus_1': { id: 'cus_1', deleted: true } });
    await stripe.deleteCustomer('cus_1');
    await stripe.deleteCustomer('cus_gone');
    expect(asked).toEqual(['DELETE /v1/customers/cus_1', 'DELETE /v1/customers/cus_gone']);
  });

  // SAFETY: mutation check: AIV-P4-029: dropped the second try from `openCheckout` -> this test failed (no such customer)
  it('a stored customer that is gone does not stop a new payment, still one page for one checkout', async () => {
    const asked: string[] = [];
    const http = Stripe.createFetchHttpClient((async (_url: URL | string, init?: RequestInit) => {
      const body = decodeURIComponent(String(init?.body));
      asked.push(new Headers(init?.headers).get('idempotency-key') ?? '');
      return body.includes('customer=cus_gone')
        ? Response.json(
            { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such customer' } },
            { status: 400 },
          )
        : Response.json({ id: 'cs_1', url: 'https://pay.example/1' });
    }) as typeof fetch);
    const stripe = stripeGateway({ secretKey: 'synthetic', webhookSecret: SECRET, page: async () => page, http });
    const ask = { checkoutId: CHECKOUT, candidateAccountId: SARA, stripeCustomerId: 'cus_gone' };
    expect(await stripe.openCheckout(ask)).toEqual({ id: 'cs_1', url: 'https://pay.example/1' });
    expect(asked).toEqual([CHECKOUT, `${CHECKOUT}:new-customer`]);
  });

  it('any other refusal to delete a customer is an error', async () => {
    const { stripe } = overHttp(
      { 'DELETE /v1/customers/cus_1': { error: { type: 'api_error', message: 'away' } } },
      500,
    );
    await expect(stripe.deleteCustomer('cus_1')).rejects.toThrow('away');
  });

  it.each([
    ['open', null, null, ['POST /v1/checkout/sessions/cs_1/expire']],
    ['expired', null, null, []],
    ['complete', 'sub_1', 'sub_1', []],
  ])('closes a payment page that is %s', async (status, subscription, sold, changes) => {
    const { stripe, asked } = overHttp({
      'GET /v1/checkout/sessions/cs_1': { id: 'cs_1', status, subscription },
      'POST /v1/checkout/sessions/cs_1/expire': { id: 'cs_1' },
    });
    expect(await stripe.closeCheckout('cs_1')).toBe(sold);
    expect(asked.slice(1)).toEqual(changes);
  });

  it('a page paid just before it could be closed is an error, never closed', async () => {
    const { stripe } = overHttp({
      'GET /v1/checkout/sessions/cs_1': { id: 'cs_1', status: 'open', subscription: null },
    });
    await expect(stripe.closeCheckout('cs_1')).rejects.toThrow();
  });
});
