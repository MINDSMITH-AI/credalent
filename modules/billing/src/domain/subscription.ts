// What a candidate has paid for (AIV-P4-001). Pure: no database, clock or Stripe. Paying never changes ranking (AGENTS.md 1.8).

/** The tools Plus unlocks, from the Plans page. */
export const PLUS_FEATURES = [
  'portfolio',
  'tailored_cv',
  'gap_report',
  'unlimited_cv_checks',
  'interview_prep',
  'ranked_alerts',
  'attach_from_portfolio',
  'feedback',
] as const;
export type PlusFeature = (typeof PLUS_FEATURES)[number];

// shortcut: a constant, not read from configuration or the pricing master data; move it there when finance sets real prices (#230).
export const PLUS_PRICE = { amountMinor: 4900, currency: 'AED', every: 'month' } as const;

/**
 * `pending`: a payment page was opened and Stripe has not confirmed a payment. `past_due`: a renewal was not paid, so
 * `currentPeriodEnd` is the end of the last month that was.
 */
export const SUBSCRIPTION_STATUSES = ['pending', 'active', 'cancel_at_period_end', 'past_due', 'ended'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export type Subscription = {
  candidateAccountId: string;
  plan: 'free' | 'plus';
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  /** The payment page that is open: our id for it, which Stripe carries back, and Stripe's own. Null once it is paid. */
  checkoutId: string | null;
  checkoutSessionId: string | null;
  /** Their row in the business dashboard's list of who pays; null once Plus ended. */
  plusMemberId: string | null;
};

export type Entitlements = { plan: 'free' | 'plus'; plusUntil?: Date; features: PlusFeature[] };

// A fresh object each time: a caller that pushes to `features` must not change every later Free answer.
const free = (): Entitlements => ({ plan: 'free', features: [] });

/** Active is Plus until Stripe says otherwise; a cancelled or unpaid renewal stays Plus until the paid period ends. */
export function entitlementsAt(subscription: Subscription | null, now: Date): Entitlements {
  if (!subscription || subscription.plan !== 'plus') return free();
  const plus =
    subscription.status === 'active' ||
    ((subscription.status === 'cancel_at_period_end' || subscription.status === 'past_due') &&
      now < subscription.currentPeriodEnd);
  return plus ? { plan: 'plus', plusUntil: subscription.currentPeriodEnd, features: [...PLUS_FEATURES] } : free();
}

/** A subscription as Stripe's API answers it now, never as an event's payload says. */
export type StripeSubscription = {
  id: string;
  customerId: string;
  status: string;
  /** Set to end rather than renew. */
  ending: boolean;
  periodStart: Date;
  periodEnd: Date;
  endedAt: Date | null;
  /** From the metadata our server wrote when it opened the payment page; null on a subscription it did not make. */
  candidateAccountId: string | null;
  checkoutId: string | null;
};

/** What a Stripe subscription means here; null for a state that says nothing yet (a first payment not finished). */
export function planFromStripe(
  stripe: Pick<StripeSubscription, 'status' | 'ending' | 'periodStart' | 'periodEnd' | 'endedAt'>,
): { status: Exclude<SubscriptionStatus, 'pending'>; currentPeriodEnd: Date } | null {
  switch (stripe.status) {
    case 'active':
      return { status: stripe.ending ? 'cancel_at_period_end' : 'active', currentPeriodEnd: stripe.periodEnd };
    // Stripe has already moved the period on to the month it could not charge for: the paid one ended where it starts.
    case 'past_due':
    case 'unpaid':
      return { status: 'past_due', currentPeriodEnd: stripe.periodStart };
    case 'canceled':
    case 'incomplete_expired':
      return { status: 'ended', currentPeriodEnd: stripe.endedAt ?? stripe.periodEnd };
    default:
      return null;
  }
}
