// Monthly usage meters (AIV-P5-045, ADR-023 point 5). Pure. A meter only records: it never changes, orders or hides
// anything about a candidate (AGENTS.md 1.8).
import type { Entitlement, FeatureKey } from './entitlements.ts';
import type { Money } from './plan.ts';

/** The monthly quotas the platform counts. */
export type MeteredFeature = Extract<FeatureKey, 'evidence.checks'>;

/** The calendar month `at` falls in, `YYYY-MM`, in the workspace's time zone. */
export const monthIn = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).format(at);

/**
 * The quota above which a counted unit is overage, and the price of one (AIV-P5-081). Null when the plan in force sells
 * none, so nothing is recorded as owed: no quota held, unlimited, the pilot, or a plan whose work waits at the quota.
 */
export const overageOf = (entitlement: Entitlement | undefined): { quota: number; price: Money } | null =>
  entitlement?.kind === 'quota' && entitlement.value !== 'unlimited' && entitlement.overage
    ? { quota: entitlement.value, price: entitlement.overage }
    : null;
