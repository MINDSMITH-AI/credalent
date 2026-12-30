import type { AuditContract } from '@credalent/audit';
import { gulfDay } from '@credalent/i18n/gulf-day';
import type { Tx } from '@credalent/db/client';
import { and, asc, desc, eq, gt, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { NewPlan, PlanStore } from '../application/plans.ts';
import { CURRENCY, type FeatureValue, type Money, type Plan, type PlanFeatures } from '../domain/plan.ts';
import { featureStore } from './featureStore.ts';
import { pendingChange, termsOn } from '../domain/subscriptionChange.ts';
import { plan, planFeature, subscriptionChange, workspaceSubscription } from './schema.ts';

const money = (amountMinor: number | null): Money | null =>
  amountMinor === null ? null : { amountMinor, currency: CURRENCY };

// The table's check constraints tie each column to its kind, so a missing one is corrupt data: fail, never read it as 0.
const present = (value: number | null) => {
  if (value === null) throw new Error('plan_feature row without the value its kind needs');
  return value;
};

const toValue = (row: typeof planFeature.$inferSelect): FeatureValue =>
  row.kind === 'number'
    ? {
        kind: 'number',
        value: present(row.numberValue),
        ...(row.overageAmountMinor !== null && {
          overage: { amountMinor: row.overageAmountMinor, currency: CURRENCY },
        }),
      }
    : row.kind === 'addon'
      ? { kind: 'addon', price: { amountMinor: present(row.addonPriceAmountMinor), currency: CURRENCY } }
      : { kind: row.kind };

const featuresOf = (rows: (typeof planFeature.$inferSelect)[]): PlanFeatures =>
  Object.fromEntries(rows.map((row) => [row.featureKey, toValue(row)]));

const toPlan = (row: typeof plan.$inferSelect, features: PlanFeatures): Plan => ({
  id: row.id,
  audience: row.audience,
  name: row.name,
  description: row.description,
  pricing: row.pricing,
  price: money(row.priceAmountMinor),
  yearlyPrice: money(row.yearlyPriceAmountMinor),
  period: row.period,
  vat: row.vat,
  trialDays: row.trialDays,
  membersIncluded: row.membersUnlimited ? 'unlimited' : row.membersIncluded,
  liveJobs: row.liveJobsUnlimited ? 'unlimited' : row.liveJobs,
  extraMember: money(row.extraMemberAmountMinor),
  eligibility: row.eligibility,
  endsAfterMonths: row.endsAfterMonths,
  onSaleFrom: row.onSaleFrom,
  visibility: row.visibility,
  features,
  status: row.status,
  isDefault: row.isDefault,
  updatedAt: row.updatedAt.toISOString(),
  everOnSale: row.everOnSale,
  // The table's check ties the three together.
  deleted:
    row.deletedAt && row.deletedBy && row.deleteReason !== null
      ? { at: row.deletedAt.toISOString(), by: row.deletedBy, reason: row.deleteReason }
      : null,
});

// Every column an operator writes: an insert and a draft's edit set the same ones.
const contentOf = (p: NewPlan) => ({
  name: p.name,
  description: p.description,
  pricing: p.pricing,
  priceAmountMinor: p.price?.amountMinor ?? null,
  yearlyPriceAmountMinor: p.yearlyPrice?.amountMinor ?? null,
  currency: CURRENCY,
  period: p.period,
  vat: p.vat,
  trialDays: p.trialDays,
  membersIncluded: p.membersIncluded === 'unlimited' ? null : p.membersIncluded,
  membersUnlimited: p.membersIncluded === 'unlimited',
  liveJobs: p.liveJobs === 'unlimited' ? null : p.liveJobs,
  liveJobsUnlimited: p.liveJobs === 'unlimited',
  extraMemberAmountMinor: p.extraMember?.amountMinor ?? null,
  eligibility: p.eligibility,
  endsAfterMonths: p.endsAfterMonths,
  onSaleFrom: p.onSaleFrom,
  visibility: p.visibility,
});

const featureRows = (p: NewPlan) =>
  Object.entries(p.features).map(([featureKey, value]) => ({
    planId: p.id,
    featureKey,
    kind: value.kind,
    numberValue: value.kind === 'number' ? value.value : null,
    addonPriceAmountMinor: value.kind === 'addon' ? value.price.amountMinor : null,
    addonCurrency: value.kind === 'addon' ? value.price.currency : null,
    overageAmountMinor: value.kind === 'number' ? (value.overage?.amountMinor ?? null) : null,
    overageCurrency: value.kind === 'number' ? (value.overage?.currency ?? null) : null,
  }));

/**
 * One plan with its features, deleted ones included (workspaces keep them); null when there is none. `lock: 'share'`
 * holds it against a change (a delete) to the end of the transaction, without holding off other readers.
 */
export async function findPlan(tx: Tx, id: string, options?: { lock: boolean | 'share' }): Promise<Plan | null> {
  const query = tx.select().from(plan).where(eq(plan.id, id));
  const [row] = await (options?.lock ? query.for(options.lock === 'share' ? 'share' : 'update') : query);
  if (!row) return null;
  return toPlan(row, featuresOf(await tx.select().from(planFeature).where(eq(planFeature.planId, id))));
}

/** The plan an operator marked for workspaces with no running subscription; the unique index allows one. */
export async function findDefaultPlan(tx: Tx): Promise<Plan | null> {
  const [row] = await tx.select({ id: plan.id }).from(plan).where(eq(plan.isDefault, true));
  return row ? findPlan(tx, row.id) : null;
}

/** The plans over one transaction; the platform audit write joins that transaction. */
export function planStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): PlanStore {
  // Workspace plans first ("workspace" sorts after "candidate"), then the order they were saved: a UUIDv7 id sorts by time.
  const listWhere = async (where: ReturnType<typeof isNull>) => {
    const [rows, values] = await Promise.all([
      tx.select().from(plan).where(where).orderBy(desc(plan.audience), asc(plan.id)),
      tx.select().from(planFeature),
    ]);
    return rows.map((row) => toPlan(row, featuresOf(values.filter((value) => value.planId === row.id))));
  };
  return {
    list: () => listWhere(isNull(plan.deletedAt)),
    deleted: () => listWhere(isNotNull(plan.deletedAt)),
    // shortcut: reads every running subscription, fine to a few hundred companies; count in SQL past that.
    async workspacesOn(planId, today) {
      const subs = await tx
        .select()
        .from(workspaceSubscription)
        .where(
          and(
            isNull(workspaceSubscription.deletedAt),
            or(isNull(workspaceSubscription.endsOn), gt(workspaceSubscription.endsOn, today)),
          ),
        );
      const changes = await tx.select().from(subscriptionChange).orderBy(asc(subscriptionChange.seq));
      return subs.filter((sub) => {
        const own = changes
          .filter((change) => change.subscriptionId === sub.id)
          .map((change) => ({ ...change, recordedOn: gulfDay(change.createdAt) }));
        return [termsOn(sub, own, today), pendingChange(sub, own, today)].some((terms) => terms?.planId === planId);
      }).length;
    },
    async markDeleted(id, { at, by, reason }) {
      await tx
        .update(plan)
        .set({ deletedAt: at, deletedBy: by, deleteReason: reason, updatedAt: sql`now()` })
        .where(eq(plan.id, id));
    },
    async restore(id) {
      await tx
        .update(plan)
        .set({ status: 'draft', deletedAt: null, deletedBy: null, deleteReason: null, updatedAt: sql`now()` })
        .where(eq(plan.id, id));
    },
    // FOR SHARE: an operator cannot edit a feature (editFeature locks it) while this plan is checked against it.
    master: () => featureStore(tx, audit).list({ share: true }),
    find: (id, options) => findPlan(tx, id, options),
    defaultPlan: () => findDefaultPlan(tx),
    async lockDefault() {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('billing.plan_default', 0))`);
    },
    async markDefault(id, isDefault) {
      await tx
        .update(plan)
        .set({ isDefault, updatedAt: sql`now()` })
        .where(eq(plan.id, id));
    },
    async insert(p) {
      // shortcut: the database clock, as billing.feature does; move to the Clock port when this module has one.
      await tx.insert(plan).values({
        ...contentOf(p),
        id: p.id,
        audience: p.audience,
        status: p.status,
        createdAt: sql`now()`,
        updatedAt: sql`now()`,
      });
      const values = featureRows(p);
      if (values.length > 0) await tx.insert(planFeature).values(values);
    },
    async updateDraft(p, expectedUpdatedAt) {
      const rows = await tx
        .update(plan)
        .set({ ...contentOf(p), updatedAt: sql`now()` })
        // To the millisecond: a JavaScript date holds no microseconds.
        .where(
          and(
            eq(plan.id, p.id),
            eq(plan.status, 'draft'),
            sql`date_trunc('milliseconds', ${plan.updatedAt}) = ${expectedUpdatedAt}::timestamptz`,
          ),
        )
        .returning({ id: plan.id });
      if (rows.length === 0) return false;
      // A draft's feature values are replaced whole; the database refuses both for a plan on sale.
      await tx.delete(planFeature).where(eq(planFeature.planId, p.id));
      const values = featureRows(p);
      if (values.length > 0) await tx.insert(planFeature).values(values);
      return true;
    },
    async markOnSale(id) {
      await tx
        .update(plan)
        .set({ status: 'on_sale', updatedAt: sql`now()` })
        .where(eq(plan.id, id));
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}
