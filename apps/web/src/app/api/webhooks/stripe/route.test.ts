import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { stripeGateway } from '@credalent/billing/composition';
import type { PlusPayments } from '@credalent/billing';
import { POST } from './route.ts';

// AIV-P4-005: the real signature check; what an event then changes is tests/integration/src/plus-payments.test.ts.
const SECRET = 'synthetic-signing-secret';
const h = vi.hoisted(() => ({ configured: true, apply: vi.fn(), error: vi.fn() }));
vi.mock('@credalent/observability', async (original) => ({
  ...(await original<typeof import('@credalent/observability')>()),
  log: { error: h.error },
}));
const gateway = stripeGateway({
  secretKey: 'synthetic',
  webhookSecret: SECRET,
  page: async () => ({ productName: '', paidUrl: '', backUrl: '' }),
});
vi.mock('@/server/plusPayments', () => ({
  getPlusPayments: () =>
    h.configured
      ? ({
          applyStripeEvent: async (body, signature) => h.apply(gateway.verify(body, signature)),
        } satisfies Pick<PlusPayments, 'applyStripeEvent'>)
      : null,
}));

const BODY = JSON.stringify({
  id: 'evt_test_001',
  type: 'customer.subscription.deleted',
  data: { object: { id: 'sub_1', note: 'sara.alqahtani@example.com' } },
});
const sign = (body: string, at = Date.now()) => {
  const t = Math.floor(at / 1000);
  return `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex')}`;
};
const post = async (body: string, signature?: string) =>
  (
    await POST(
      new Request('https://credalent.example/api/webhooks/stripe', {
        method: 'POST',
        body,
        headers: signature === undefined ? {} : { 'stripe-signature': signature },
      }),
    )
  ).status;

beforeEach(() => {
  vi.resetAllMocks();
  h.configured = true;
  h.apply.mockResolvedValue('applied');
});

describe('POST /api/webhooks/stripe (AIV-P4-005)', () => {
  it('a signed event is applied once and answered 200', async () => {
    expect(await post(BODY, sign(BODY))).toBe(200);
    expect(h.apply).toHaveBeenCalledExactlyOnceWith({
      id: 'evt_test_001',
      type: 'customer.subscription.deleted',
      subscriptionId: 'sub_1',
    });
  });

  // SAFETY: mutation check: answered 200 for InvalidSignature -> the changed body and the stale timestamp failed
  it.each([
    ['no Stripe-Signature header', BODY, undefined],
    ['a body changed after signing', BODY.replace('sub_1', 'sub_2'), sign(BODY)],
    ['a timestamp outside the tolerance', BODY, sign(BODY, Date.now() - 6 * 60_000)],
  ])('Scenario: An unsigned or tampered event is refused: %s', async (_what, body, signature) => {
    expect(await post(body, signature)).toBe(400);
    expect(h.apply).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
  });

  it('answers 503 and does nothing until Stripe’s keys are set', async () => {
    h.configured = false;
    expect(await post(BODY, sign(BODY))).toBe(503);
    expect(h.apply).not.toHaveBeenCalled();
  });

  it('answers 500 when it could not be applied, so Stripe sends it again, and logs none of it', async () => {
    h.apply.mockRejectedValue(new Error(`failed on ${BODY}`));
    expect(await post(BODY, sign(BODY))).toBe(500);
    expect(h.error).toHaveBeenCalledOnce();
    expect(JSON.stringify(h.error.mock.calls)).not.toMatch(/sara|sub_1|evt_/);
  });

  it('Scenario: A payment for an ended Plus is raised by Stripe’s ids only (AIV-P4-029)', async () => {
    h.apply.mockResolvedValue({ paidAfterEnd: { eventId: 'evt_test_001', subscriptionId: 'sub_1' } });
    expect(await post(BODY, sign(BODY))).toBe(200);
    expect(h.error).toHaveBeenCalledExactlyOnceWith(
      { area: 'stripe-webhook', 'stripe.event_id': 'evt_test_001', 'stripe.subscription_id': 'sub_1' },
      'payment for an ended subscription',
    );
  });

  it('a paid subscription no account holds is acknowledged and raised for a person', async () => {
    h.apply.mockResolvedValue('unmatched');
    expect(await post(BODY, sign(BODY))).toBe(200);
    expect(h.error).toHaveBeenCalledExactlyOnceWith({ area: 'stripe-webhook' }, 'paid subscription matches no account');
  });
});
