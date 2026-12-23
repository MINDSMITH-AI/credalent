import type { Tx } from '@credalent/db/client';
import type { Entitlement } from '../domain/entitlements.ts';
import { monthIn, OVERAGE_PRICE, quotaOf, type MeteredFeature } from '../domain/meter.ts';
import type { Money } from '../domain/plan.ts';

/** One workspace's meter for one month: how much was counted, and how much of it ran above the quota. */
export type MonthUsage = { month: string; used: number; overageUnits: number; overage: Money };

export type UsageStore = {
  /** False when this item was counted before, in any month. */
  countOnce(item: {
    workspaceId: string;
    featureKey: MeteredFeature;
    itemId: string;
    month: string;
    at: Date;
  }): Promise<boolean>;
  /** Adds one to the month's meter in one statement; above `quota` it adds one overage unit at `price` too. */
  add(unit: {
    workspaceId: string;
    featureKey: MeteredFeature;
    month: string;
    quota: number | null;
    price: Money;
    at: Date;
  }): Promise<void>;
  find(workspaceId: string, featureKey: MeteredFeature, month: string): Promise<Omit<MonthUsage, 'month'> | null>;
  /** Whether this item was counted, in any month. */
  has(workspaceId: string, featureKey: MeteredFeature, itemId: string): Promise<boolean>;
};

export type UsagePorts = {
  storeFor(tx: Tx): UsageStore;
  /** The workspace's IANA time zone, which decides the month. */
  timeZoneOf(tx: Tx, workspaceId: string): Promise<string>;
  /** Read in the meter's own transaction, so it takes no second connection (AIV-P1-552). */
  entitlementOf(tx: Tx, workspaceId: string, key: MeteredFeature): Promise<Entitlement | undefined>;
  now(): Date;
};

export function usageUseCases({ storeFor, timeZoneOf, entitlementOf, now }: UsagePorts) {
  const usageIn = async (tx: Tx, workspaceId: string, featureKey: MeteredFeature, month: string) => ({
    month,
    ...((await storeFor(tx).find(workspaceId, featureKey, month)) ?? {
      used: 0,
      overageUnits: 0,
      overage: { amountMinor: 0, currency: 'AED' as const },
    }),
  });
  return {
    usageIn,
    counted: (tx: Tx, workspaceId: string, featureKey: MeteredFeature, itemId: string) =>
      storeFor(tx).has(workspaceId, featureKey, itemId),
    async usageNow(tx: Tx, workspaceId: string, featureKey: MeteredFeature) {
      return usageIn(tx, workspaceId, featureKey, monthIn(now(), await timeZoneOf(tx, workspaceId)));
    },
    /**
     * Counts `itemId` once, in the month `at` (when the work was done) falls in. The quota is the one in force when it is
     * counted, so a later plan change alters no unit already counted.
     * shortcut: a unit delivered after a plan change is priced on the new plan; keep the quota's history if it matters.
     */
    async record(tx: Tx, unit: { workspaceId: string; featureKey: MeteredFeature; itemId: string; at: Date }) {
      const { workspaceId, featureKey, at } = unit;
      const month = monthIn(at, await timeZoneOf(tx, workspaceId));
      const store = storeFor(tx);
      if (!(await store.countOnce({ ...unit, month, at: now() }))) return;
      const quota = quotaOf(await entitlementOf(tx, workspaceId, featureKey));
      await store.add({ workspaceId, featureKey, month, quota, price: OVERAGE_PRICE[featureKey], at: now() });
    },
  };
}
