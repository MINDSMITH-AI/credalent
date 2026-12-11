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
export const PLUS_PRICE = { amountMinor: 4900, currency: 'AED' } as const;

export const SUBSCRIPTION_STATUSES = ['active', 'cancel_at_period_end', 'ended'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export type Subscription = {
  candidateAccountId: string;
  plan: 'free' | 'plus';
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
};

export type Entitlements = { plan: 'free' | 'plus'; plusUntil?: Date; features: PlusFeature[] };

// A fresh object each time: a caller that pushes to `features` must not change every later Free answer.
const free = (): Entitlements => ({ plan: 'free', features: [] });

/** Active is Plus until Stripe says otherwise; a cancelled month stays Plus until its paid period ends. */
export function entitlementsAt(subscription: Subscription | null, now: Date): Entitlements {
  if (!subscription || subscription.plan !== 'plus') return free();
  const plus =
    subscription.status === 'active' ||
    (subscription.status === 'cancel_at_period_end' && now < subscription.currentPeriodEnd);
  return plus ? { plan: 'plus', plusUntil: subscription.currentPeriodEnd, features: [...PLUS_FEATURES] } : free();
}
