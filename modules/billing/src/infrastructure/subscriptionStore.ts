import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { count, eq, lte, sql } from 'drizzle-orm';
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
    async countByPlan(today) {
      // One subscription per workspace (unique), so a row is a workspace.
      const rows = await tx
        .select({ planId: workspaceSubscription.planId, workspaces: count() })
        .from(workspaceSubscription)
        .where(lte(workspaceSubscription.startsOn, today))
        .groupBy(workspaceSubscription.planId);
      return Object.fromEntries(rows.map((row) => [row.planId, row.workspaces]));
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
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`billing.complimentary:${candidateAccountId}`}, 0))`,
      );
    },
    get: (candidateAccountId) => subscriptionStore(tx).get(candidateAccountId),
    async grantPlusUntil(candidateAccountId, endsAt, now) {
      // shortcut: the Stripe webhook writer (AIV-P4-005) must take this same per-account lock, and a complimentary row keeps
      // an old `stripe_subscription_id`, so a late Stripe event for it could flip the row; give a complimentary Plus its own
      // marker (or clear the old ids) when that writer exists.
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
