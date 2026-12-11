import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { asc, desc, eq, sql } from 'drizzle-orm';
import type { PlanStore } from '../application/plans.ts';
import { CURRENCY, type FeatureValue, type Money, type Plan, type PlanFeatures } from '../domain/plan.ts';
import { featureStore } from './featureStore.ts';
import { plan, planFeature } from './schema.ts';

const money = (amountMinor: number | null): Money | null =>
  amountMinor === null ? null : { amountMinor, currency: CURRENCY };

const toValue = (row: typeof planFeature.$inferSelect): FeatureValue =>
  row.kind === 'number'
    ? { kind: 'number', value: row.numberValue ?? 0 }
    : row.kind === 'addon'
      ? { kind: 'addon', price: { amountMinor: row.addonPriceAmountMinor ?? 0, currency: CURRENCY } }
      : { kind: row.kind };

const featuresOf = (rows: (typeof planFeature.$inferSelect)[]): PlanFeatures =>
  Object.fromEntries(rows.map((row) => [row.featureKey, toValue(row)]));

const toPlan = (row: typeof plan.$inferSelect, features: PlanFeatures): Plan => ({
  id: row.id,
  audience: row.audience,
  name: row.name,
  description: row.description,
  price: { amountMinor: row.priceAmountMinor, currency: CURRENCY },
  yearlyPrice: money(row.yearlyPriceAmountMinor),
  period: row.period,
  vat: row.vat,
  trialDays: row.trialDays,
  membersIncluded: row.membersIncluded,
  liveJobs: row.liveJobs,
  extraMember: money(row.extraMemberAmountMinor),
  eligibility: row.eligibility,
  endsAfterMonths: row.endsAfterMonths,
  onSaleFrom: row.onSaleFrom,
  visibility: row.visibility,
  features,
  status: row.status,
});

/** The plans over one transaction; the platform audit write joins that transaction. */
export function planStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): PlanStore {
  return {
    // Workspace plans first ("workspace" sorts after "candidate"), then the order they were saved: a UUIDv7 id sorts by time.
    list: async () => {
      const [rows, values] = await Promise.all([
        tx.select().from(plan).orderBy(desc(plan.audience), asc(plan.id)),
        tx.select().from(planFeature),
      ]);
      return rows.map((row) => toPlan(row, featuresOf(values.filter((value) => value.planId === row.id))));
    },
    master: () => featureStore(tx, audit).list(),
    async find(id, options) {
      const query = tx.select().from(plan).where(eq(plan.id, id));
      const [row] = await (options?.lock ? query.for('update') : query);
      if (!row) return null;
      return toPlan(row, featuresOf(await tx.select().from(planFeature).where(eq(planFeature.planId, id))));
    },
    async insert(p) {
      // shortcut: the database clock, as billing.feature does; move to the Clock port when this module has one.
      await tx.insert(plan).values({
        id: p.id,
        audience: p.audience,
        name: p.name,
        description: p.description,
        priceAmountMinor: p.price.amountMinor,
        yearlyPriceAmountMinor: p.yearlyPrice?.amountMinor ?? null,
        currency: p.price.currency,
        period: p.period,
        vat: p.vat,
        trialDays: p.trialDays,
        membersIncluded: p.membersIncluded,
        liveJobs: p.liveJobs,
        extraMemberAmountMinor: p.extraMember?.amountMinor ?? null,
        eligibility: p.eligibility,
        endsAfterMonths: p.endsAfterMonths,
        onSaleFrom: p.onSaleFrom,
        visibility: p.visibility,
        status: p.status,
        createdAt: sql`now()`,
        updatedAt: sql`now()`,
      });
      const values = Object.entries(p.features).map(([featureKey, value]) => ({
        planId: p.id,
        featureKey,
        kind: value.kind,
        numberValue: value.kind === 'number' ? value.value : null,
        addonPriceAmountMinor: value.kind === 'addon' ? value.price.amountMinor : null,
        addonCurrency: value.kind === 'addon' ? value.price.currency : null,
      }));
      if (values.length > 0) await tx.insert(planFeature).values(values);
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
