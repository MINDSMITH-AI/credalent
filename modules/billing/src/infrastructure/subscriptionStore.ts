import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { lockInTransaction } from '@credalent/db/with-workspace';
import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { gulfDay } from '@credalent/i18n/gulf-day';
import type {
  ComplimentaryStore,
  DeletedSubscription,
  SubscriptionExtras,
  WorkspaceSubscriptionStore,
} from '../application/subscriptions.ts';
import { addOnsHeld, appliedChanges, termsOn, type Change } from '../domain/subscriptionChange.ts';
import type { Override, OverrideValue } from '../domain/subscriptionExtras.ts';
import { gives, subscriptionRuns, workspaceEntitlements, type FeatureKey } from '../domain/entitlements.ts';
import type { Plan } from '../domain/plan.ts';
import { salesSteps, type CompanySales, type PlusSales } from '../domain/sales.ts';
import { featureStore, listFeatures } from './featureStore.ts';
import { findPlan, planStore } from './planStore.ts';
import { subscriptionStore } from './repository.ts';
import {
  billingDetails,
  invoice,
  plan as planTable,
  planFeature,
  plusMember,
  subscription,
  subscriptionAddon,
  subscriptionChange,
  subscriptionOverride,
  workspaceSubscription,
} from './schema.ts';
import { vatStore } from './vatStore.ts';
import { VAT_COUNTRY } from '../domain/workspaceSubscription.ts';

/** SAFETY: every read of subscriptions that gives a plan, an invoice or a figure leaves a deleted one out (AIV-P2-240). */
const live = isNull(workspaceSubscription.deletedAt);

/** Workspace subscriptions over one transaction; the platform audit write joins that transaction. */
export function workspaceSubscriptionStore(
  tx: Tx,
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>,
  scopedTo: string,
): WorkspaceSubscriptionStore {
  return {
    tx,
    // Held for share: a plan cannot be deleted between the check and the write that moves a workspace onto it.
    plan: (id) => planStore(tx, audit).find(id, { lock: 'share' }),
    master: () => featureStore(tx, audit).list({ share: true }),
    vatRules: () => vatStore(tx, audit).rules(),
    async country() {
      const [row] = await tx
        .select({ country: billingDetails.countryKey })
        .from(billingDetails)
        .where(eq(billingDetails.workspaceId, scopedTo));
      return row?.country ?? VAT_COUNTRY;
    },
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
        .where(and(eq(workspaceSubscription.workspaceId, workspaceId), live));
      return row ?? null;
    },
    async insert(row) {
      // No conflict target: either unique key (the request, the workspace's live one) turns the insert into nothing.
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
    async lockChanges(subscriptionId) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`billing.change:${subscriptionId}`}, 0))`);
    },
    addOnKeys: async (subscriptionId) =>
      (await tx.select().from(subscriptionAddon).where(eq(subscriptionAddon.subscriptionId, subscriptionId))).map(
        (row) => row.featureKey,
      ),
    changes: (subscriptionId) => readChanges(tx, subscriptionId),
    async changeByRequestKey(requestKey) {
      const [row] = await tx
        .select({ id: subscriptionChange.id })
        .from(subscriptionChange)
        .where(eq(subscriptionChange.requestKey, requestKey));
      return row ?? null;
    },
    async insertChange(change) {
      await tx.insert(subscriptionChange).values(change);
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
    recordWorkspace: (operatorId, entry) =>
      audit.record({ tx, workspaceId: scopedTo, actor: { type: 'operator', id: operatorId } }, entry),
    defaultPlan: () => planStore(tx, audit).defaultPlan(),
    extras: (workspaceId, today) => findSubscriptionExtras(tx, workspaceId, today),
    async end(subscriptionId, endsOn) {
      await tx
        .update(workspaceSubscription)
        .set({ status: 'ended', endsOn })
        .where(eq(workspaceSubscription.id, subscriptionId));
    },
    async resume(subscriptionId) {
      await tx
        .update(workspaceSubscription)
        .set({ status: 'active', endsOn: null })
        .where(eq(workspaceSubscription.id, subscriptionId));
    },
    // The same key as the invoice use cases take (invoiceStore.lock).
    lockInvoices: () => lockInTransaction(tx, `billing.invoices:${scopedTo}`),
    async invoiceCounts(subscriptionId) {
      const rows = await tx
        .select({ number: invoice.number })
        .from(invoice)
        .where(and(eq(invoice.workspaceId, scopedTo), eq(invoice.subscriptionId, subscriptionId)));
      const numbered = rows.filter((row) => row.number !== null).length;
      return { drafts: rows.length - numbered, numbered };
    },
    async markDeleted(subscriptionId, { at, by, reason }) {
      await tx
        .update(workspaceSubscription)
        .set({ deletedAt: at, deletedBy: by, deleteReason: reason })
        .where(eq(workspaceSubscription.id, subscriptionId));
    },
    async deletedById(subscriptionId) {
      const [row] = await tx
        .select()
        .from(workspaceSubscription)
        .where(
          and(
            eq(workspaceSubscription.id, subscriptionId),
            eq(workspaceSubscription.workspaceId, scopedTo),
            isNotNull(workspaceSubscription.deletedAt),
          ),
        );
      return row ?? null;
    },
    async undelete(subscriptionId, trialEndedOn) {
      await tx
        .update(workspaceSubscription)
        .set({ deletedAt: null, deletedBy: null, deleteReason: null, ...(trialEndedOn && { trialEndedOn }) })
        .where(eq(workspaceSubscription.id, subscriptionId));
    },
  };
}

/** Every soft-deleted subscription, newest first (AIV-P2-240). */
export async function readDeletedSubscriptions(tx: Tx): Promise<DeletedSubscription[]> {
  const rows = await tx
    .select({ sub: workspaceSubscription, planName: planTable.name })
    .from(workspaceSubscription)
    .innerJoin(planTable, eq(planTable.id, workspaceSubscription.planId))
    .where(isNotNull(workspaceSubscription.deletedAt))
    .orderBy(desc(workspaceSubscription.deletedAt));
  return rows.flatMap(({ sub, planName }) =>
    sub.deletedAt && sub.deletedBy && sub.deleteReason !== null
      ? [
          {
            id: sub.id,
            workspaceId: sub.workspaceId,
            planName,
            deletedAt: sub.deletedAt.toISOString(),
            deletedBy: sub.deletedBy,
            reason: sub.deleteReason,
          },
        ]
      : [],
  );
}

/** A subscription's changes in the order they were recorded. */
const readChanges = async (tx: Tx, subscriptionId: string): Promise<Change[]> => {
  const rows = await tx
    .select()
    .from(subscriptionChange)
    .where(eq(subscriptionChange.subscriptionId, subscriptionId))
    .orderBy(asc(subscriptionChange.seq));
  return rows.map(({ planId, members, effectiveOn, createdAt }) => ({
    planId,
    members,
    effectiveOn,
    // So a change superseded by one made from 00:00 Gulf on its own due day has applied (ADR-023 point 23).
    recordedOn: gulfDay(createdAt),
  }));
};

// The table's check ties the number to its kind, so a missing one is corrupt data: fail, never read it as 0.
const toValue = ({ kind, numberValue }: typeof subscriptionOverride.$inferSelect): OverrideValue => {
  if (kind !== 'number') return { kind };
  if (numberValue === null) throw new Error('subscription_override number row without a number');
  return { kind, value: numberValue };
};

/**
 * Workspaces per plan id today, among subscriptions started by `today`, each on the plan its newest started change names.
 * One subscription per workspace (unique), so a row is a workspace.
 */
export async function countWorkspacesByPlan(tx: Tx, today: string): Promise<Record<string, number>> {
  const latest = tx
    .selectDistinctOn([subscriptionChange.subscriptionId], {
      subscriptionId: subscriptionChange.subscriptionId,
      changedPlanId: subscriptionChange.planId,
    })
    .from(subscriptionChange)
    .where(lte(subscriptionChange.effectiveOn, today))
    .orderBy(subscriptionChange.subscriptionId, desc(subscriptionChange.seq))
    .as('latest');
  const planId = sql<string>`coalesce(${latest.changedPlanId}, ${workspaceSubscription.planId})`;
  const rows = await tx
    .select({ planId, workspaces: count() })
    .from(workspaceSubscription)
    .leftJoin(latest, eq(latest.subscriptionId, workspaceSubscription.id))
    // One that has reached its end day reads the default plan, so it is on no plan (AIV-P5-079).
    .where(
      and(
        live,
        lte(workspaceSubscription.startsOn, today),
        or(isNull(workspaceSubscription.endsOn), gt(workspaceSubscription.endsOn, today)),
      ),
    )
    .groupBy(planId);
  return Object.fromEntries(rows.map((row) => [row.planId, row.workspaces]));
}

/**
 * Workspaces that have each feature at `now`, by key: every running subscription read as the entitlement check reads it
 * (plan, add-ons held, live overrides), so a bought add-on counts and a feature an override turns off does not.
 * shortcut: one read per running subscription, and workspaces with no subscription (on the default plan) are not
 * counted, because billing holds no list of workspaces; count in SQL, or from the directory, past a few hundred.
 */
export async function countWorkspacesByFeature(tx: Tx, now: Date): Promise<Record<string, number>> {
  const today = gulfDay(now);
  const rows = await tx
    .select({ workspaceId: workspaceSubscription.workspaceId })
    .from(workspaceSubscription)
    .where(live);
  const master = await listFeatures(tx);
  const plans = new Map<string, Plan | null>();
  const counts: Record<string, number> = {};
  for (const { workspaceId } of rows) {
    const held = await findSubscriptionExtras(tx, workspaceId, today);
    if (!held || !subscriptionRuns(held, now)) continue;
    if (!plans.has(held.planId)) plans.set(held.planId, await findPlan(tx, held.planId));
    const plan = plans.get(held.planId);
    // A running subscription's plan is a foreign key: missing is corrupt, never "no default" (which grants all).
    if (!plan) throw new Error('subscription without its plan');
    const has = workspaceEntitlements({ master, plan, subscription: held, now });
    for (const { key } of master) if (gives(has[key as FeatureKey])) counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/**
 * One workspace's terms on `today` (its plan and seats after the changes that have started), its add-ons and every
 * override, ended ones included: the use case drops those. An add-on a change dropped is left out.
 */
export async function findSubscriptionExtras(
  tx: Tx,
  ofWorkspace: string,
  today: string,
): Promise<SubscriptionExtras | null> {
  const [row] = await tx
    .select()
    .from(workspaceSubscription)
    .where(and(eq(workspaceSubscription.workspaceId, ofWorkspace), live));
  if (!row) return null;
  const changes = await readChanges(tx, row.id);
  const { planId, members } = termsOn(row, changes, today);
  const keys = (await tx.select().from(subscriptionAddon).where(eq(subscriptionAddon.subscriptionId, row.id))).map(
    (addOn) => addOn.featureKey,
  );
  const applied = appliedChanges(changes, today).map((change) => change.planId);
  const offered =
    applied.length > 0
      ? await tx
          .select()
          .from(planFeature)
          .where(and(inArray(planFeature.planId, applied), eq(planFeature.kind, 'addon')))
      : [];
  const addOns = addOnsHeld(keys, changes, today, (ofPlan, key) =>
    offered.some((feature) => feature.planId === ofPlan && feature.featureKey === key),
  );
  const overrides = await tx.select().from(subscriptionOverride).where(eq(subscriptionOverride.subscriptionId, row.id));
  return {
    planId,
    members,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    addOns,
    overrides: overrides.map((o): Override => ({ featureKey: o.featureKey, value: toValue(o), endsOn: o.endsOn })),
  };
}

/** Every writer of one candidate's subscription (an operator, a payment page, a Stripe event) takes its turn. */
export const lockCandidateSubscription = (tx: Tx, candidateAccountId: string): Promise<void> =>
  lockInTransaction(tx, `billing.complimentary:${candidateAccountId}`);

/** A candidate's subscription over an account-scoped transaction: the account filter and row-level security both apply. */
export function complimentaryStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): ComplimentaryStore {
  return {
    lock: (candidateAccountId) => lockCandidateSubscription(tx, candidateAccountId),
    get: (candidateAccountId) => subscriptionStore(tx).get(candidateAccountId),
    async grantPlusUntil(candidateAccountId, endsAt, now) {
      // `cancel_at_period_end` is Plus until the period ends and Free after, which is what a complimentary Plus is
      // (entitlementsAt). The old Stripe subscription's id goes, so a late event for it matches nothing here and cannot
      // flip the row (AIV-P4-005). The customer id stays for a later payment, and so does a payment page that is open: a
      // payment made there is the candidate's own and is recorded.
      // shortcut: that payment replaces the complimentary end day, so a candidate who pays in an old tab and then cancels
      // loses the rest of it; expire the page at Stripe on a grant when the console can reach the payment gateway.
      const values = {
        plan: 'plus',
        status: 'cancel_at_period_end',
        currentPeriodEnd: endsAt,
        stripeSubscriptionId: null,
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

/**
 * Every company's price since its subscription started (AIV-P2-222): opaque ids, plan names and money only.
 * shortcut: reads every subscription, fine to a few hundred companies; keep a monthly total past that.
 */
export async function readCompanySales(tx: Tx): Promise<CompanySales[]> {
  const subs = await tx.select().from(workspaceSubscription).where(live);
  const addOns = await tx.select().from(subscriptionAddon);
  const master = await listFeatures(tx);
  const plans = new Map<string, Plan>();
  const load = async (id: string) => {
    if (plans.has(id)) return;
    const plan = await findPlan(tx, id);
    // A foreign key: missing is corrupt, never a price of 0.
    if (!plan) throw new Error('subscription without its plan');
    plans.set(id, plan);
  };
  const companies: CompanySales[] = [];
  for (const sub of subs) {
    const changes = await readChanges(tx, sub.id);
    for (const { planId } of [sub, ...changes]) await load(planId);
    const keys = addOns.filter((a) => a.subscriptionId === sub.id).map((a) => a.featureKey);
    companies.push({
      workspaceId: sub.workspaceId,
      startsOn: sub.startsOn,
      endsOn: sub.endsOn,
      steps: salesSteps(sub, changes, keys, (id) => plans.get(id) as Plan, master),
    });
  }
  return companies;
}

export const readPlusSales = (tx: Tx): Promise<PlusSales[]> => tx.select().from(plusMember);
