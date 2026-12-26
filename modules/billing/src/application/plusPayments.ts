import type { NewPlatformEntry } from '@credalent/audit';
import {
  entitlementsAt,
  planFromStripe,
  type StripeSubscription,
  type Subscription,
  type SubscriptionStatus,
} from '../domain/subscription.ts';
import type { SubscriptionStore } from './entitlements.ts';

// Paying for Plus (AIV-P4-004, AIV-P4-005). Opening a payment page grants nothing: only a verified Stripe event does,
// from what Stripe's API then answers, never from the event's payload (AGENTS.md 3.11).

/** Stripe, behind the adapter in infrastructure. Every call but `verify` goes to Stripe's API and may throw. */
export type PaymentGateway = {
  /** The same `checkoutId` always answers the same page, so two tabs opened at once cannot make two. */
  openCheckout(input: {
    checkoutId: string;
    candidateAccountId: string;
    stripeCustomerId: string | null;
  }): Promise<{ id: string; url: string }>;
  checkout(sessionId: string): Promise<{ status: string | null; url: string | null }>;
  subscription(id: string): Promise<StripeSubscription>;
  /**
   * Stripe's page to pay the renewal that failed, with another card, which the next renewals then use. `paid` once it
   * went through; null while Stripe has nothing open to pay.
   */
  unpaidInvoice(subscriptionId: string): Promise<{ url: string } | 'paid' | null>;
  /**
   * The event of a body signed by Stripe: its id, its type and the subscription it is about (null when it is about none
   * or is a type not handled). Throws `InvalidSignature` before anything is parsed.
   */
  verify(rawBody: string, signature: string): { id: string; type: string; subscriptionId: string | null };
};

/** Not signed by Stripe, changed after signing, or too old. */
export class InvalidSignature extends Error {
  override name = 'InvalidSignature';
}

export type PlusPaymentStore = SubscriptionStore & {
  /** Until the transaction ends: every writer of this account's subscription takes its turn. */
  lock(candidateAccountId: string): Promise<void>;
  /** False when the event was applied before, or is being applied by another delivery that commits. */
  recordEvent(eventId: string, candidateAccountId: string, at: Date): Promise<boolean>;
  /** Free until paid, with no Stripe subscription. */
  startPending(candidateAccountId: string, checkoutId: string, at: Date): Promise<void>;
  saveSession(candidateAccountId: string, checkoutId: string, sessionId: string): Promise<void>;
  savePaid(
    candidateAccountId: string,
    paid: { stripe: StripeSubscription; status: SubscriptionStatus; currentPeriodEnd: Date },
    at: Date,
  ): Promise<void>;
  publishChanged(candidateAccountId: string, eventId: string, at: Date): Promise<void>;
  /** Queues "update your card" in this transaction. */
  paymentFailed(candidateAccountId: string): Promise<void>;
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

export type PlusPaymentPorts = {
  gateway: PaymentGateway;
  inAccount<T>(candidateAccountId: string, work: (store: PlusPaymentStore) => Promise<T>): Promise<T>;
  newId(): string;
  now(): Date;
};

/**
 * `url`: Stripe's page to send the candidate to. `confirming`: they have paid and Stripe's event is on its way.
 * `already_plus` opens nothing, and nor does `nothing_due`: a renewal failed and Stripe has no invoice open for it.
 */
export type CheckoutStart = { url: string } | 'confirming' | 'already_plus' | 'nothing_due';

/** `ignored`: about nothing here. `unmatched`: a live, paying Stripe subscription that no account holds. */
export type StripeEventOutcome = 'applied' | 'duplicate' | 'ignored' | 'unmatched';

/** The platform log's actor where no person made the change: a verified Stripe event did. */
const STRIPE_ACTOR = '00000000-0000-0000-0000-000000000000';

export const plusPaymentUseCases = ({ gateway, inAccount, newId, now }: PlusPaymentPorts) => ({
  /** Stripe's page to pay on. `candidateAccountId` is the candidate session's, never client input. */
  async startCheckout(candidateAccountId: string): Promise<CheckoutStart> {
    let expired: string | null = null;
    for (;;) {
      const open = await inAccount(candidateAccountId, async (store) => {
        // SAFETY: two presses at once take turns, and the second finds the first one's checkout id.
        await store.lock(candidateAccountId);
        const row = await store.get(candidateAccountId);
        // SAFETY: a failed renewal is paid on its own invoice: a new page would sell a second subscription.
        if (row?.status === 'past_due' && row.stripeSubscriptionId) return { unpaid: row.stripeSubscriptionId };
        if (entitlementsAt(row, now()).plan === 'plus') return 'already_plus' as const;
        const stripeCustomerId = row?.stripeCustomerId ?? null;
        if (row?.checkoutId && row.checkoutId !== expired)
          return { checkoutId: row.checkoutId, sessionId: row.checkoutSessionId, stripeCustomerId };
        const checkoutId = newId();
        await store.startPending(candidateAccountId, checkoutId, now());
        return { checkoutId, sessionId: null, stripeCustomerId };
      });
      if (typeof open === 'string') return open;
      if ('unpaid' in open) {
        const invoice = await gateway.unpaidInvoice(open.unpaid);
        return invoice === 'paid' ? 'confirming' : (invoice ?? 'nothing_due');
      }
      const { checkoutId, sessionId, stripeCustomerId } = open;
      if (!sessionId) {
        const page = await gateway.openCheckout({ checkoutId, candidateAccountId, stripeCustomerId });
        await inAccount(candidateAccountId, (store) => store.saveSession(candidateAccountId, checkoutId, page.id));
        return { url: page.url };
      }
      const page = await gateway.checkout(sessionId);
      if (page.status === 'open' && page.url) return { url: page.url };
      // SAFETY: a page is replaced only once Stripe says it can take no payment, so two are never payable at once.
      if (page.status !== 'expired') return 'confirming';
      expired = checkoutId;
    }
  },

  /** Throws `InvalidSignature`, having read and stored nothing; any other throw is worth Stripe's retry. */
  async applyStripeEvent(rawBody: string, signature: string): Promise<StripeEventOutcome> {
    const event = gateway.verify(rawBody, signature);
    const { subscriptionId } = event;
    if (!subscriptionId) return 'ignored';
    const { candidateAccountId } = await gateway.subscription(subscriptionId);
    if (!candidateAccountId) return 'ignored';
    return inAccount(candidateAccountId, async (store) => {
      await store.lock(candidateAccountId);
      const at = now();
      // Asked again under the lock: events arrive out of order, and an answer from before another delivery's change must
      // not overwrite it. The call holds a connection, bounded by the adapter's timeout.
      const stripe = await gateway.subscription(subscriptionId);
      const next = planFromStripe(stripe);
      const row = await store.get(candidateAccountId);
      const live = next?.status === 'active' || next?.status === 'cancel_at_period_end';
      // Not recorded: once a person has put the row right, sending the event again applies it.
      if (!next || !row || !holds(row, stripe, live)) return live ? 'unmatched' : 'ignored';
      if (!(await store.recordEvent(event.id, candidateAccountId, at))) return 'duplicate';
      const changed =
        row.stripeSubscriptionId !== stripe.id ||
        row.status !== next.status ||
        row.currentPeriodEnd.getTime() !== next.currentPeriodEnd.getTime();
      if (changed) await store.savePaid(candidateAccountId, { stripe, ...next }, at);
      if (event.type === 'invoice.payment_failed' && next.status === 'past_due')
        await store.paymentFailed(candidateAccountId);
      if (!changed) return 'applied';
      await store.publishChanged(candidateAccountId, event.id, at);
      await store.recordPlatform({
        actorId: STRIPE_ACTOR,
        action: 'subscription.plus_changed',
        subject: { type: 'candidate_account', id: candidateAccountId },
        before: { status: row.status },
        after: { status: next.status, subscriptionEndsOn: next.currentPeriodEnd.toISOString().slice(0, 10) },
      });
      return 'applied';
    });
  },
});

/**
 * SAFETY: whether the row is this Stripe subscription's: the one it holds, or the one bought on its open payment page,
 * once paid, or cancelled before any event of it arrived (which frees a `pending` row to buy again). An old
 * subscription's late event matches neither, so it cannot end or renew a later Plus.
 */
const holds = (row: Subscription, stripe: StripeSubscription, live: boolean): boolean =>
  row.stripeSubscriptionId === stripe.id ||
  (row.checkoutId !== null &&
    row.checkoutId === stripe.checkoutId &&
    (live || (row.status === 'pending' && stripe.status === 'canceled')));
