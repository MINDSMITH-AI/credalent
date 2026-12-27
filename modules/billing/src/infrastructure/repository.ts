import type { Tx } from '@credalent/db/client';
import { eq } from 'drizzle-orm';
import type { SubscriptionStore } from '../application/entitlements.ts';
import { subscription } from './schema.ts';

/** The first layer of isolation is this filter; row-level security on `app.candidate_account_id` is the second. */
export const subscriptionStore = (tx: Tx): SubscriptionStore => ({
  async get(candidateAccountId) {
    const [row] = await tx
      .select({
        candidateAccountId: subscription.candidateAccountId,
        plan: subscription.plan,
        status: subscription.status,
        currentPeriodEnd: subscription.currentPeriodEnd,
        stripeCustomerId: subscription.stripeCustomerId,
        stripeSubscriptionId: subscription.stripeSubscriptionId,
        checkoutId: subscription.checkoutId,
        checkoutSessionId: subscription.checkoutSessionId,
        plusMemberId: subscription.plusMemberId,
      })
      .from(subscription)
      .where(eq(subscription.candidateAccountId, candidateAccountId));
    return row ?? null;
  },
});
