import type { NewPlatformEntry } from '@credalent/audit';
import { gulfDay } from '@credalent/i18n/gulf-day';
import { plusNetMinor } from '../domain/sales.ts';
import {
  entitlementsAt,
  planFromStripe,
  type StripeSubscription,
  type Subscription,
  type SubscriptionStatus,
} from '../domain/subscription.ts';
import type { VatTreatment } from '../domain/vat.ts';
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
  /** Makes sure the page can take no payment: the subscription it already sold, or null when it sold none. */
  closeCheckout(sessionId: string): Promise<string | null>;
  subscription(id: string): Promise<StripeSubscription>;
  /** Ends it when the paid period does (`ending`), or renews it again; no charge either way. */
  setEnding(id: string, ending: boolean): Promise<StripeSubscription>;
  /** Ends it now if it has not ended, and stops every unpaid invoice of it, so nothing more is charged or can be paid. */
  end(id: string): Promise<StripeSubscription>;
  /** With the email and card typed on Stripe's page; done already is done. */
  deleteCustomer(id: string): Promise<void>;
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
  /** The payment page is settled, and this is the account's customer at Stripe now, if any. The plan is left as it is. */
  settleCheckout(candidateAccountId: string, stripeCustomerId: string | null, at: Date): Promise<void>;
  savePaid(
    candidateAccountId: string,
    paid: {
      stripe: Omit<StripeSubscription, 'customerId'> & { customerId: string | null };
      status: SubscriptionStatus;
      currentPeriodEnd: Date;
    },
    at: Date,
  ): Promise<void>;
  vatRules(): Promise<VatTreatment[]>;
  /** Counts who pays on the business dashboard (ADR-031). Once for each id: adding it again changes nothing. */
  addMember(member: { id: string; startedOn: string; netMinor: number }): Promise<void>;
  /** `endedOn`: the first day they no longer pay, never the day they joined; null while they pay. No row, no change. */
  setMemberEnd(id: string, endedOn: string | null): Promise<void>;
  /** `cause`: the Stripe event's id, or an id of its own for the candidate's press. Published once for each. */
  publishChanged(candidateAccountId: string, cause: string, at: Date): Promise<void>;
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

/**
 * `ignored`: about nothing here. `unmatched`: a live, paying Stripe subscription that no account holds. `paidAfterEnd`:
 * a payment for a subscription that is over, by Stripe's own ids, for a person to look at.
 */
export type StripeEventOutcome =
  'applied' | 'duplicate' | 'ignored' | 'unmatched' | { paidAfterEnd: { eventId: string; subscriptionId: string } };

/**
 * The platform log's actor: Stripe's word made the change. Never the candidate's id, even for their own press (its note
 * says so): the operator console shows an actor's name, and operators see no candidate's (ADR-012).
 */
const STRIPE_ACTOR = '00000000-0000-0000-0000-000000000000';

export const plusPaymentUseCases = ({ gateway, inAccount, newId, now }: PlusPaymentPorts) => {
  /**
   * SAFETY: decided on what Stripe says now, not on the row, which an event on its way has not reached: a renewal just
   * paid keeps its month, and one that just failed is not tried again.
   * shortcut: Stripe charges a renewal about an hour after its month starts, so a cancellation in that hour still pays for
   * that month (and Plus lasts through it; the dialog says so); void the draft invoice if anyone minds.
   */
  async function stopPaying(store: PlusPaymentStore, row: Subscription, id: string, note: string): Promise<void> {
    const found = await gateway.subscription(id);
    const stripe = found.status !== 'active' ? await gateway.end(id) : await gateway.setEnding(id, true);
    const status = planFromStripe(stripe)?.status;
    if (status !== 'cancel_at_period_end' && status !== 'ended')
      throw new Error('Stripe did not stop the subscription');
    await saveChange(store, row, stripe, { cause: newId(), at: now(), note });
  }

  return {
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
        const over = next?.status === 'ended';
        const paidAfterEnd =
          over && event.type === 'invoice.paid' ? { paidAfterEnd: { eventId: event.id, subscriptionId } } : null;
        const held = row !== null && holds(row, stripe, live);
        // Not recorded: once a person has put the row right, sending the event again applies it.
        if (!next || !row || !(held || refunded(row, stripe))) return paidAfterEnd ?? (live ? 'unmatched' : 'ignored');
        if (!(await store.recordEvent(event.id, candidateAccountId, at))) return 'duplicate';
        // SAFETY: Stripe leaves the last invoice open when it gives up on a renewal, and a tab still open could pay it.
        if (over) await gateway.end(subscriptionId);
        if (held) await saveChange(store, row, stripe, { cause: event.id, at });
        else await store.settleCheckout(candidateAccountId, stripe.customerId, at);
        return paidAfterEnd ?? 'applied';
      });
    },

    /**
     * The candidate stops paying (AIV-P4-006): Plus stays to the end of the paid month and is not renewed. A renewal that
     * failed has no paid month left, so it ends now. False when there is no paid Plus to cancel. Throws when Stripe did not
     * do it, having changed nothing here.
     */
    cancel: (candidateAccountId: string): Promise<boolean> =>
      inAccount(candidateAccountId, async (store) => {
        await store.lock(candidateAccountId);
        const row = await store.get(candidateAccountId);
        if (!row?.stripeSubscriptionId) return false;
        await stopPaying(store, row, row.stripeSubscriptionId, 'Cancelled by the candidate');
        return true;
      }),

    /**
     * The account is about to be deleted: nothing may charge it afterwards, a payment page still open in another tab or
     * paid a moment ago included, and Stripe keeps no customer of it. Throws when that is not certain, so that nothing is
     * deleted; trying again then finds what is already done.
     */
    close: (candidateAccountId: string): Promise<void> =>
      inAccount(candidateAccountId, async (store) => {
        await store.lock(candidateAccountId);
        const row = await store.get(candidateAccountId);
        // Nothing at Stripe, or an earlier try finished there.
        if (!row?.checkoutId && !row?.stripeCustomerId) return;
        let subscriptionId = row.stripeSubscriptionId;
        if (row.checkoutId) {
          const { checkoutId, stripeCustomerId } = row;
          // A page whose id was never saved is the same page asked for again.
          const sessionId =
            row.checkoutSessionId ??
            (await gateway.openCheckout({ checkoutId, candidateAccountId, stripeCustomerId })).id;
          subscriptionId = await gateway.closeCheckout(sessionId);
        }
        // SAFETY: now, not at the period end: a renewal already started would still be charged after the account is gone.
        const stripe = subscriptionId && (await gateway.end(subscriptionId));
        if (stripe && planFromStripe(stripe)?.status !== 'ended')
          throw new Error('Stripe did not end the subscription');
        // The page may have made a customer the row does not know yet.
        for (const customerId of new Set([row.stripeCustomerId, stripe && stripe.customerId]))
          if (customerId) await gateway.deleteCustomer(customerId);
        await store.settleCheckout(candidateAccountId, null, now());
        if (stripe)
          await saveChange(
            store,
            row,
            { ...stripe, customerId: null },
            { cause: newId(), at: now(), note: 'Cancelled with the account' },
          );
      }),

    /** Renews a cancelled Plus again while its paid month runs, charging nothing now. As `cancel`. */
    resume: (candidateAccountId: string): Promise<boolean> =>
      inAccount(candidateAccountId, async (store) => {
        await store.lock(candidateAccountId);
        const row = await store.get(candidateAccountId);
        const id = row?.stripeSubscriptionId;
        if (!row || !id || row.status !== 'cancel_at_period_end' || entitlementsAt(row, now()).plan !== 'plus')
          return false;
        const stripe = await gateway.setEnding(id, false);
        if (planFromStripe(stripe)?.status !== 'active') throw new Error('Stripe did not renew the subscription');
        await saveChange(store, row, stripe, { cause: newId(), at: now(), note: 'Resumed by the candidate' });
        return true;
      }),
  };
};

/** Stores what Stripe answered where it differs, publishes it and audits it last. */
async function saveChange(
  store: PlusPaymentStore,
  row: Subscription,
  stripe: Parameters<PlusPaymentStore['savePaid']>[1]['stripe'],
  { cause, at, note }: { cause: string; at: Date; note?: string },
): Promise<void> {
  const answer = planFromStripe(stripe);
  if (!answer) return;
  const { candidateAccountId } = row;
  // Plus after a failed renewal stopped with the paid month, not on the later day Stripe closed the subscription.
  const next =
    answer.status === 'ended' && row.stripeSubscriptionId === stripe.id && ['past_due', 'ended'].includes(row.status)
      ? { ...answer, currentPeriodEnd: row.currentPeriodEnd }
      : answer;
  if (
    row.stripeSubscriptionId === stripe.id &&
    row.status === next.status &&
    row.currentPeriodEnd.getTime() === next.currentPeriodEnd.getTime()
  )
    return;
  await store.savePaid(candidateAccountId, { stripe, ...next }, at);
  await countMember(store, row, { ...next, stripeSubscriptionId: stripe.id }, at);
  // Once per month that failed, whichever of Stripe's events says so first: a retry of the same invoice changes nothing.
  if (next.status === 'past_due') await store.paymentFailed(candidateAccountId);
  await store.publishChanged(candidateAccountId, cause, at);
  await store.recordPlatform({
    actorId: STRIPE_ACTOR,
    action: 'subscription.plus_changed',
    subject: { type: 'candidate_account', id: candidateAccountId },
    ...(note && { note }),
    before: { status: row.status },
    after: { status: next.status, subscriptionEndsOn: gulfDay(next.currentPeriodEnd) },
  });
}

/** The business dashboard's row of who pays (AIV-P2-228), with the change it follows. */
async function countMember(
  store: PlusPaymentStore,
  { plusMemberId: id, status: before, stripeSubscriptionId: held }: Subscription,
  next: { status: SubscriptionStatus; currentPeriodEnd: Date; stripeSubscriptionId: string },
  at: Date,
): Promise<void> {
  if (!id) return;
  const paying = next.status === 'active' || next.status === 'cancel_at_period_end';
  // The first payment alone needs the price: a cancellation or renewal must not wait on the VAT rule.
  if (paying && held !== next.stripeSubscriptionId) {
    const startedOn = gulfDay(at);
    // shortcut: with no UAE VAT rule in force the first payment's event fails and grants nothing until Stripe's retry finds
    // one, rather than count a wrong price or nobody; grant Plus and count later once an operator can retire the rule.
    await store.addMember({ id, startedOn, netMinor: plusNetMinor(await store.vatRules(), startedOn) });
  }
  // A second unpaid month, or Stripe giving up, does not move the day they stopped paying.
  if (paying || before !== 'past_due')
    await store.setMemberEnd(id, next.status === 'active' ? null : gulfDay(next.currentPeriodEnd));
}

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

/**
 * The open payment page's subscription, cancelled before any event of it arrived, while the row holds something else (a
 * complimentary Plus): the page is settled, or it would read as being confirmed for ever.
 */
const refunded = (row: Subscription, stripe: StripeSubscription): boolean =>
  row.checkoutId !== null && row.checkoutId === stripe.checkoutId && stripe.status === 'canceled';
