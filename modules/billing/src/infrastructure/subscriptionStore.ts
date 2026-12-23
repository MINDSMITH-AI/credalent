import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { count, eq, lte, sql } from 'drizzle-orm';
import type {
  ComplimentaryStore,
  SubscriptionExtras,
  WorkspaceSubscriptionStore,
} from '../application/subscriptions.ts';
import type { Override, OverrideValue } from '../domain/subscriptionExtras.ts';
import { featureStore } from './featureStore.ts';
import { planStore } from './planStore.ts';
import { subscriptionStore } from './repository.ts';
import { subscription, subscriptionAddon, subscriptionOverride, workspaceSubscription } from './schema.ts';
import { vatStore } from './vatStore.ts';

/** Workspace subscriptions over one transaction; the platform audit write joins that transaction. */
export function workspaceSubscriptionStore(
  tx: Tx,
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>,
  scopedTo: string,
): WorkspaceSubscriptionStore {
  return {
    plan: (id) => planStore(tx, audit).find(id),
    master: () => featureStore(tx, audit).list({ share: true }),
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
    async insertExtras(subscriptionId, addOns, overrides) {
      if (addOns.length > 0)
        await tx.insert(subscriptionAddon).values(addOns.map((featureKey) => ({ subscriptionId, featureKey })));
      if (overrides.length > 0)
        await tx.insert(subscriptionOverride).values(
          overrides.map(({ featureKey, value, endsOn }) => ({
            subscriptionId,
            featureKey,
            kind: value.kind,
            numberValue: value.kind === 'number' ? value.value : null,
            endsOn,
          })),
        );
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
    recordWorkspace: (operatorId, entry) =>
      audit.record({ tx, workspaceId: scopedTo, actor: { type: 'operator', id: operatorId } }, entry),
  };
}

// The table's check ties the number to its kind, so a missing one is corrupt data: fail, never read it as 0.
const toValue = ({ kind, numberValue }: typeof subscriptionOverride.$inferSelect): OverrideValue => {
  if (kind !== 'number') return { kind };
  if (numberValue === null) throw new Error('subscription_override number row without a number');
  return { kind, value: numberValue };
};

/** Workspaces per plan id among subscriptions started by `today`. One subscription per workspace (unique), so a row is a workspace. */
export async function countWorkspacesByPlan(tx: Tx, today: string): Promise<Record<string, number>> {
  const rows = await tx
    .select({ planId: workspaceSubscription.planId, workspaces: count() })
    .from(workspaceSubscription)
    .where(lte(workspaceSubscription.startsOn, today))
    .groupBy(workspaceSubscription.planId);
  return Object.fromEntries(rows.map((row) => [row.planId, row.workspaces]));
}

/** One workspace's add-ons and every override, ended ones included: the use case drops those. */
export async function findSubscriptionExtras(tx: Tx, ofWorkspace: string): Promise<SubscriptionExtras | null> {
  const [row] = await tx.select().from(workspaceSubscription).where(eq(workspaceSubscription.workspaceId, ofWorkspace));
  if (!row) return null;
  const addOns = await tx.select().from(subscriptionAddon).where(eq(subscriptionAddon.subscriptionId, row.id));
  const overrides = await tx.select().from(subscriptionOverride).where(eq(subscriptionOverride.subscriptionId, row.id));
  return {
    planId: row.planId,
    members: row.members,
    startsOn: row.startsOn,
    addOns: addOns.map((addOn) => addOn.featureKey),
    overrides: overrides.map((o): Override => ({ featureKey: o.featureKey, value: toValue(o), endsOn: o.endsOn })),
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
