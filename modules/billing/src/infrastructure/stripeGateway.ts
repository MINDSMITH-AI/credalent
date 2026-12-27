import { Stripe } from 'stripe';
import { z } from 'zod';
import { InvalidSignature, type PaymentGateway } from '../application/plusPayments.ts';
import { PLUS_PRICE, type StripeSubscription } from '../domain/subscription.ts';

/** What Stripe's page calls the thing being bought, and where it sends the candidate back to. */
export type CheckoutPage = { productName: string; paidUrl: string; backUrl: string };

const id = z.string().min(1);
const checkoutObject = z.object({ mode: z.string(), subscription: id.nullish() });
// Where an invoice names its subscription moved with API version 2025-03-31; the version is the webhook endpoint's.
const invoiceObject = z.object({
  subscription: id.nullish(),
  parent: z.object({ subscription_details: z.object({ subscription: id }).nullish() }).nullish(),
});
const eventShape = z.object({ id, type: z.string(), data: z.object({ object: z.unknown() }) });

/** The subscription an event is about, only to ask Stripe about it; null for every type Plus does not handle. */
function subscriptionOf(type: string, object: unknown): string | null {
  switch (type) {
    case 'checkout.session.completed': {
      const { mode, subscription } = checkoutObject.parse(object);
      return (mode === 'subscription' && subscription) || null;
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const { subscription, parent } = invoiceObject.parse(object);
      return subscription ?? parent?.subscription_details?.subscription ?? null;
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return z.object({ id }).parse(object).id;
    default:
      return null;
  }
}

const isGone = (error: unknown): boolean =>
  error instanceof Stripe.errors.StripeInvalidRequestError && error.code === 'resource_missing';

/** A subscription Stripe will never charge for again. */
const OVER = new Set<string>(['canceled', 'incomplete_expired']);

const date = (seconds: number) => new Date(seconds * 1000);
const uuidOrNull = (value: string | undefined) => (z.uuid().safeParse(value).success && value) || null;

/** Exported for its test. */
export function toSubscription(stripe: Stripe.Subscription): StripeSubscription {
  const [item] = stripe.items.data;
  if (!item) throw new Error('Stripe subscription without an item');
  return {
    id: stripe.id,
    customerId: typeof stripe.customer === 'string' ? stripe.customer : stripe.customer.id,
    status: stripe.status,
    ending: stripe.cancel_at_period_end || stripe.cancel_at !== null,
    periodStart: date(item.current_period_start),
    periodEnd: date(stripe.cancel_at ?? item.current_period_end),
    endedAt: stripe.ended_at === null ? null : date(stripe.ended_at),
    candidateAccountId: uuidOrNull(stripe.metadata['candidate_account_id']),
    checkoutId: uuidOrNull(stripe.metadata['checkout_id']),
  };
}

/** What Stripe is asked for: a month of Plus at billing's own price, and opaque ids only, never a name or an email. */
export function checkoutParams(
  { checkoutId, candidateAccountId, stripeCustomerId }: Parameters<PaymentGateway['openCheckout']>[0],
  { productName, paidUrl, backUrl }: CheckoutPage,
): Stripe.Checkout.SessionCreateParams {
  const metadata = { candidate_account_id: candidateAccountId, checkout_id: checkoutId };
  return {
    mode: 'subscription',
    // Cards only: a delayed method would complete the page before any money has moved.
    allowed_payment_method_types: ['card'],
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: PLUS_PRICE.currency.toLowerCase(),
          unit_amount: PLUS_PRICE.amountMinor,
          recurring: { interval: PLUS_PRICE.every },
          product_data: { name: productName },
        },
      },
    ],
    client_reference_id: candidateAccountId,
    metadata,
    subscription_data: { metadata },
    ...(stripeCustomerId && { customer: stripeCustomerId }),
    success_url: paidUrl,
    cancel_url: backUrl,
  };
}

/**
 * Stripe's API and webhook signatures (AIV-P4-004, AIV-P4-005). Stripe is sent opaque ids only: the candidate types
 * their email and card on Stripe's own page, and neither reaches Credalent.
 */
export function stripeGateway({
  secretKey,
  webhookSecret,
  page,
  http,
}: {
  secretKey: string;
  webhookSecret: string;
  page: () => Promise<CheckoutPage>;
  /** Stripe's own by default; a test answers in its place. */
  http?: Stripe.HttpClient;
}): PaymentGateway {
  // One retry of 10 seconds for each call: a webhook asks Stripe while it holds a database connection, two calls for most
  // events and a few more for a subscription that is over.
  const stripe = new Stripe(secretKey, {
    timeout: 10_000,
    maxNetworkRetries: 1,
    telemetry: false,
    ...(http && { httpClient: http }),
  });
  return {
    async openCheckout({ checkoutId, candidateAccountId, stripeCustomerId }) {
      const texts = await page();
      const open = (customer: string | null, idempotencyKey: string) =>
        stripe.checkout.sessions.create(
          checkoutParams({ checkoutId, candidateAccountId, stripeCustomerId: customer }, texts),
          { idempotencyKey },
        );
      // shortcut: Stripe repeats its first answer for a key, a 500 too, for about a day, so one bad answer keeps this
      // candidate from paying until then; start a new checkout id on a 5xx if it is ever seen.
      const session = await open(stripeCustomerId, checkoutId).catch((error: unknown) => {
        if (!stripeCustomerId || !isGone(error)) throw error;
        // Deleted at Stripe by a deletion that did not finish here: Stripe makes a new customer, still one page per id.
        return open(null, `${checkoutId}:new-customer`);
      });
      if (!session.url) throw new Error('Stripe opened a payment page without an address');
      return { id: session.id, url: session.url };
    },
    async checkout(sessionId) {
      const { status, url } = await stripe.checkout.sessions.retrieve(sessionId);
      return { status, url };
    },
    async closeCheckout(sessionId) {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      // Paid between the two calls, this throws: a page that was paid cannot be expired.
      if (session.status === 'open') await stripe.checkout.sessions.expire(sessionId);
      if (session.status !== 'complete') return null;
      const { subscription } = session;
      if (!subscription) throw new Error('Stripe completed a payment page without a subscription');
      return typeof subscription === 'string' ? subscription : subscription.id;
    },
    subscription: async (subscriptionId) => toSubscription(await stripe.subscriptions.retrieve(subscriptionId)),
    setEnding: async (subscriptionId, ending) =>
      toSubscription(await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: ending })),
    async end(subscriptionId) {
      const found = await stripe.subscriptions.retrieve(subscriptionId);
      const ended = OVER.has(found.status) ? found : await stripe.subscriptions.cancel(subscriptionId);
      // Cancelling stops Stripe collecting them, but the page of an open or a given-up invoice still takes a payment.
      for (const status of ['open', 'uncollectible'] as const) {
        const { data } = await stripe.invoices.list({ subscription: subscriptionId, status, limit: 100 });
        for (const invoice of data) await stripe.invoices.voidInvoice(invoice.id);
      }
      // A renewal in its first hour: never finalised, so never charged.
      const { data: drafts } = await stripe.invoices.list({
        subscription: subscriptionId,
        status: 'draft',
        limit: 100,
      });
      for (const invoice of drafts)
        if (invoice.auto_advance) await stripe.invoices.update(invoice.id, { auto_advance: false });
      return toSubscription(ended);
    },
    async deleteCustomer(customerId) {
      try {
        await stripe.customers.del(customerId);
      } catch (error) {
        // Deleted by an earlier try, or by hand.
        if (!(error instanceof Stripe.errors.StripeInvalidRequestError && error.code === 'resource_missing'))
          throw error;
      }
    },
    async unpaidInvoice(subscriptionId) {
      // Without this Stripe charges the old card again next month: the card that pays becomes the subscription's.
      const { latest_invoice: invoice } = await stripe.subscriptions.update(subscriptionId, {
        payment_settings: { save_default_payment_method: 'on_subscription' },
        expand: ['latest_invoice'],
      });
      if (!invoice || typeof invoice === 'string') return null;
      if (invoice.status === 'paid') return 'paid';
      return invoice.status === 'open' && invoice.hosted_invoice_url ? { url: invoice.hosted_invoice_url } : null;
    },
    verify(rawBody, signature) {
      let signed: unknown;
      try {
        // SAFETY: the signature over the raw body and its age (5 minutes, Stripe's default) come before any parsing.
        signed = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
      } catch (error) {
        // Not kept as the cause: Stripe's error carries the payload (AGENTS.md 3.11).
        if (error instanceof Stripe.errors.StripeSignatureVerificationError) throw new InvalidSignature();
        throw error;
      }
      const event = eventShape.parse(signed);
      return { id: event.id, type: event.type, subscriptionId: subscriptionOf(event.type, event.data.object) };
    },
  };
}
