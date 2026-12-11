import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { eq, sql } from 'drizzle-orm';
import type { ComplimentaryStore, WorkspaceSubscriptionStore } from '../application/subscriptions.ts';
import { planStore } from './planStore.ts';
import { subscriptionStore } from './repository.ts';
import { subscription, workspaceSubscription } from './schema.ts';
import { vatStore } from './vatStore.ts';

/** Workspace subscriptions over one transaction; the platform audit write joins that transaction. */
export function workspaceSubscriptionStore(
  tx: Tx,
  audit: Pick<AuditContract, 'recordPlatform'>,
): WorkspaceSubscriptionStore {
  return {
    plan: (id) => planStore(tx, audit).find(id),
    vatRules: () => vatStore(tx, audit).rules(),
    async byRequestKey(requestKey) {
      const [row] = await tx
        .select()
        .from(workspaceSubscription)
        .where(eq(workspaceSubscription.requestKey, requestKey));
      return row ?? null;
    },
    async byWorkspace(workspaceId) {
      const [row] = await tx
        .select()
        .from(workspaceSubscription)
        .where(eq(workspaceSubscription.workspaceId, workspaceId));
      return row ?? null;
    },
    async insert(row) {
      // No conflict target: either unique key (the request, the workspace) turns the insert into nothing.
      const inserted = await tx
        .insert(workspaceSubscription)
        .values(row)
        .onConflictDoNothing()
        .returning({ id: workspaceSubscription.id });
      return inserted.length === 1;
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}

/** A candidate's subscription over an account-scoped transaction: the account filter and row-level security both apply. */
export function complimentaryStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): ComplimentaryStore {
  return {
    async lock(candidateAccountId) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing.complimentary:${candidateAccountId}`}))`);
    },
    get: (candidateAccountId) => subscriptionStore(tx).get(candidateAccountId),
    async grantPlusUntil(candidateAccountId, endsAt, now) {
      // `cancel_at_period_end` is Plus until the period ends and Free after, which is what a complimentary Plus is
      // (entitlementsAt). An existing row keeps its Stripe ids: only the plan, the status and the end change, and the new
      // row has none because no payment is behind it.
      const values = {
        plan: 'plus',
        status: 'cancel_at_period_end',
        currentPeriodEnd: endsAt,
        updatedAt: now,
      } as const;
      await tx
        .insert(subscription)
        .values({ candidateAccountId, createdAt: now, ...values })
        .onConflictDoUpdate({ target: subscription.candidateAccountId, set: values });
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}
