// Paying for Plus (AIV-P4-004). Pure: no React, no I/O (ADR-003).
import type { PlusFeature, PlusPlan } from '@credalent/billing';

/**
 * AIV-P1-802: no Plus tool is built yet, so nothing new is sold. The one rule: the payment action, the payment page and
 * every button into it read this. A renewal that failed is still paid, as an existing member's own.
 */
export const PLUS_ON_SALE: boolean = false;
export const PLUS_CHECKOUT = '/candidates/plus/checkout';
/** Where Stripe sends the candidate after paying. It grants nothing: the page waits for the confirmed payment. */
export const PLUS_PAID = `${PLUS_CHECKOUT}?paid=1`;
/** My applications, saying that a Plus member has nothing to buy. */
export const ALREADY_PLUS = '/candidates/me?plus=already';

/** What Plus adds, in the CPay artboard's order. */
export const ORDER_FEATURES = [
  'portfolio',
  'tailored_cv',
  'gap_report',
  'unlimited_cv_checks',
  'interview_prep',
  'ranked_alerts',
  'feedback',
] as const satisfies readonly PlusFeature[];

/** Why no page opened. */
export type CheckoutFailure = 'failed' | 'nothing_due';

export type CheckoutStep = 'order' | 'unavailable' | 'confirming' | 'paid' | 'past_due' | 'already_plus';

/** What the page shows, from the stored plan. `back` is that the address says Stripe sent them here, which proves nothing. */
export function checkoutStep(plan: PlusPlan, { back, available }: { back: boolean; available: boolean }): CheckoutStep {
  if (plan.status === 'past_due') return 'past_due';
  if (plan.plus) return back && plan.paid ? 'paid' : 'already_plus';
  if (back && plan.status === 'pending') return 'confirming';
  return available ? 'order' : 'unavailable';
}
