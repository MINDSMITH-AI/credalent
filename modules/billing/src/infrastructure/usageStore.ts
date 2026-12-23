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
    async add({ quota, price, at, ...key }) {
      const first = price && quota !== null && quota < 1 ? 1 : 0;
      // The row lock of the upsert makes two checks at once each see the other's count.
      const above = sql`(case when ${usageMeter.used} + 1 > ${price ? quota : null}::int then 1 else 0 end)`;
      await tx
        .insert(usageMeter)
        .values({
          ...key,
          used: 1,
          overageUnits: first,
          overageAmountMinor: first * (price?.amountMinor ?? 0),
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: [usageMeter.workspaceId, usageMeter.featureKey, usageMeter.month],
          set: {
            used: sql`${usageMeter.used} + 1`,
            overageUnits: sql`${usageMeter.overageUnits} + ${above}`,
            overageAmountMinor: sql`${usageMeter.overageAmountMinor} + ${above} * ${price?.amountMinor ?? 0}::int`,
            updatedAt: at,
          },
        });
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
