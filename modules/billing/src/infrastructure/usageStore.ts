import type { Tx } from '@credalent/db/client';
import { and, eq, sql } from 'drizzle-orm';
import type { UsageStore } from '../application/usage.ts';
import { usageItem, usageMeter } from './schema.ts';

export function usageStore(tx: Tx): UsageStore {
  return {
    async countOnce({ at, ...item }) {
      const inserted = await tx
        .insert(usageItem)
        .values({ ...item, countedAt: at })
        .onConflictDoNothing()
        .returning({ itemId: usageItem.itemId });
      return inserted.length === 1;
    },
    async add({ overage, at, ...key }) {
      const first = overage && overage.quota < 1 ? 1 : 0;
      const price = overage?.price.amountMinor ?? 0;
      // The row lock of the upsert makes two checks at once each see the other's count.
      const above = overage
        ? sql`(case when ${usageMeter.used} + 1 > ${overage.quota}::int then 1 else 0 end)`
        : sql`0`;
      await tx
        .insert(usageMeter)
        .values({
          ...key,
          used: 1,
          overageUnits: first,
          overageAmountMinor: first * price,
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: [usageMeter.workspaceId, usageMeter.featureKey, usageMeter.month],
          set: {
            used: sql`${usageMeter.used} + 1`,
            overageUnits: sql`${usageMeter.overageUnits} + ${above}`,
            overageAmountMinor: sql`${usageMeter.overageAmountMinor} + ${above} * ${price}::int`,
            updatedAt: at,
          },
        });
    },
    async has(workspaceId, featureKey, itemId) {
      const rows = await tx
        .select({ itemId: usageItem.itemId })
        .from(usageItem)
        .where(
          and(
            eq(usageItem.workspaceId, workspaceId),
            eq(usageItem.featureKey, featureKey),
            eq(usageItem.itemId, itemId),
          ),
        );
      return rows.length > 0;
    },
    async find(workspaceId, featureKey, month) {
      const [row] = await tx
        .select()
        .from(usageMeter)
        .where(
          and(
            eq(usageMeter.workspaceId, workspaceId),
            eq(usageMeter.featureKey, featureKey),
            eq(usageMeter.month, month),
          ),
        );
      return row
        ? {
            used: row.used,
            overageUnits: row.overageUnits,
            overage: { amountMinor: row.overageAmountMinor, currency: row.overageCurrency },
          }
        : null;
    },
  };
}
