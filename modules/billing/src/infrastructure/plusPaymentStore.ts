import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { enqueue } from '@credalent/db/outbox';
import { and, eq } from 'drizzle-orm';
import type { PlusPaymentStore } from '../application/plusPayments.ts';
import { PlanChangedV1 } from '../domain/events.ts';
import { subscriptionStore } from './repository.ts';
import { outbox, stripeEvent, subscription } from './schema.ts';
import { lockCandidateSubscription } from './subscriptionStore.ts';

/** The outbox envelope needs a workspace and a candidate's Plus has none: the reserved tenant no workspace has (ADR-022). */
const NO_WORKSPACE = '00000000-0000-0000-0000-000000000000';

const mine = (candidateAccountId: string) => eq(subscription.candidateAccountId, candidateAccountId);

/** Paying for Plus over an account-scoped transaction: the account filter and row-level security both apply. */
export function plusPaymentStore(
  tx: Tx,
  audit: Pick<AuditContract, 'recordPlatform'>,
  paymentFailed: (tx: Tx, candidateAccountId: string) => Promise<void>,
): PlusPaymentStore {
  return {
    get: (candidateAccountId) => subscriptionStore(tx).get(candidateAccountId),
    lock: (candidateAccountId) => lockCandidateSubscription(tx, candidateAccountId),
    async recordEvent(id, candidateAccountId, receivedAt) {
      const inserted = await tx
        .insert(stripeEvent)
        .values({ id, candidateAccountId, receivedAt })
        .onConflictDoNothing()
        .returning({ id: stripeEvent.id });
      return inserted.length === 1;
    },
    async startPending(candidateAccountId, checkoutId, at) {
      const values = {
        plan: 'free',
        status: 'pending',
        currentPeriodEnd: at,
        stripeSubscriptionId: null,
        checkoutId,
        checkoutSessionId: null,
        updatedAt: at,
      } as const;
      await tx
        .insert(subscription)
        .values({ candidateAccountId, createdAt: at, ...values })
        .onConflictDoUpdate({ target: subscription.candidateAccountId, set: values });
    },
    async saveSession(candidateAccountId, checkoutId, checkoutSessionId) {
      // Only while that page is still the open one: a payment may have landed since.
      await tx
        .update(subscription)
        .set({ checkoutSessionId })
        .where(and(mine(candidateAccountId), eq(subscription.checkoutId, checkoutId)));
    },
    async clearCheckout(candidateAccountId, updatedAt) {
      await tx
        .update(subscription)
        .set({ checkoutId: null, checkoutSessionId: null, updatedAt })
        .where(mine(candidateAccountId));
    },
    async forgetCustomer(candidateAccountId, updatedAt) {
      await tx.update(subscription).set({ stripeCustomerId: null, updatedAt }).where(mine(candidateAccountId));
    },
    async savePaid(candidateAccountId, { stripe, status, currentPeriodEnd }, at) {
      await tx
        .update(subscription)
        .set({
          plan: 'plus',
          status,
          currentPeriodEnd,
          stripeCustomerId: stripe.customerId,
          stripeSubscriptionId: stripe.id,
          checkoutId: null,
          checkoutSessionId: null,
          updatedAt: at,
        })
        .where(mine(candidateAccountId));
    },
    publishChanged: (candidateAccountId, cause, occurredAt) =>
      enqueue(tx, outbox, PlanChangedV1, {
        workspaceId: NO_WORKSPACE,
        payload: { candidateAccountId },
        dedupeKey: `plus:${cause}`,
        occurredAt,
      }),
    paymentFailed: (candidateAccountId) => paymentFailed(tx, candidateAccountId),
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}
