import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { asc, desc, eq, sql } from 'drizzle-orm';
import type { PlanStore } from '../application/plans.ts';
import { CURRENCY, type Money, type Plan } from '../domain/plan.ts';
import { plan } from './schema.ts';

const money = (amountMinor: number | null): Money | null =>
  amountMinor === null ? null : { amountMinor, currency: CURRENCY };

const toPlan = (row: typeof plan.$inferSelect): Plan => ({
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
  status: row.status,
});

/** The plans over one transaction; the platform audit write joins that transaction. */
export function planStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): PlanStore {
  return {
    // Workspace plans first ("workspace" sorts after "candidate"), then the order they were saved: a UUIDv7 id sorts by time.
    list: async () => (await tx.select().from(plan).orderBy(desc(plan.audience), asc(plan.id))).map(toPlan),
    async find(id, options) {
      const query = tx.select().from(plan).where(eq(plan.id, id));
      const [row] = await (options?.lock ? query.for('update') : query);
      return row ? toPlan(row) : null;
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
