import { InvalidSignature } from '@credalent/billing';
import { log } from '@credalent/observability';
import { getPlusPayments } from '@/server/plusPayments';
import { publicEntry } from '@/server/publicEntry';

// Stripe's events for candidate Plus (AIV-P4-005, docs/runbooks/plus-payments.md). 503 until the keys are set, so Stripe
// keeps an event and sends it again. The body is never logged, and nor is an error's message, which can repeat it.
export const POST = publicEntry(
  "Stripe's payment events; refused unless the raw body carries Stripe's own signature, checked before it is parsed",
  async (request: Request): Promise<Response> => {
    const payments = getPlusPayments();
    if (!payments) return new Response(null, { status: 503 });
    const signature = request.headers.get('stripe-signature');
    if (!signature) return new Response(null, { status: 400 });
    try {
      const outcome = await payments.applyStripeEvent(await request.text(), signature);
      // Someone is paying for a Plus that no account here holds: a person has to look in Stripe.
      if (outcome === 'unmatched') log.error({ area: 'stripe-webhook' }, 'paid subscription matches no account');
      // Paid for a Plus that is over: a person checks it in Stripe and refunds it if nothing was received for it.
      if (typeof outcome === 'object')
        log.error(
          {
            area: 'stripe-webhook',
            'stripe.event_id': outcome.paidAfterEnd.eventId,
            'stripe.subscription_id': outcome.paidAfterEnd.subscriptionId,
          },
          'payment for an ended subscription',
        );
      return new Response(null, { status: 200 });
    } catch (error) {
      if (error instanceof InvalidSignature) return new Response(null, { status: 400 });
      // Anything else is worth another delivery: Stripe retries a 5xx for three days, and nothing was stored.
      log.error({ area: 'stripe-webhook', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'failed');
      return new Response(null, { status: 500 });
    }
  },
);
