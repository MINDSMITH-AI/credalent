import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { enqueue } from '@credalent/db/outbox';
import { and, eq, sql } from 'drizzle-orm';
import type { PlusPaymentStore } from '../application/plusPayments.ts';
import { PlanChangedV1 } from '../domain/events.ts';
import { subscriptionStore } from './repository.ts';
import { outbox, plusMember, stripeEvent, subscription } from './schema.ts';
import { lockCandidateSubscription } from './subscriptionStore.ts';
import { vatStore } from './vatStore.ts';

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
        // Random, not a uuidv7: the time inside one would match this row's times and give the member away.
        plusMemberId: sql`gen_random_uuid()`,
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
    async settleCheckout(candidateAccountId, stripeCustomerId, updatedAt) {
      await tx
        .update(subscription)
        .set({ stripeCustomerId, checkoutId: null, checkoutSessionId: null, plusMemberId: null, updatedAt })
        .where(mine(candidateAccountId));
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
          // An ended subscription never comes back, so nothing needs the member again.
          ...(status === 'ended' && { plusMemberId: null }),
          updatedAt: at,
        })
        .where(mine(candidateAccountId));
    },
    vatRules: () => vatStore(tx, audit).rules(),
    async addMember(member) {
      await tx.insert(plusMember).values(member).onConflictDoNothing();
    },
    async setMemberEnd(id, endedOn) {
      // shortcut: joined and left on one day counts as one day, because the table refuses an end on the day of joining;
      // allow equal days if that matters.
      await tx
        .update(plusMember)
        .set({ endedOn: endedOn && sql`greatest(${endedOn}::date, ${plusMember.startedOn} + 1)` })
        .where(eq(plusMember.id, id));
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
