// Monthly usage meters (AIV-P5-045, ADR-023 point 5). Pure. A meter only records: it never changes, orders or hides
// anything about a candidate (AGENTS.md 1.8).
import type { Entitlement, FeatureKey } from './entitlements.ts';
import type { Money } from './plan.ts';

/** The monthly quotas the platform counts. */
export type MeteredFeature = Extract<FeatureKey, 'evidence.checks'>;

/** What one unit above the quota costs (owner, 11 Dec 2026, #1359); a feature without a price records no overage. */
export const OVERAGE_PRICE: Partial<Record<FeatureKey, Money>> = {
  'evidence.checks': { amountMinor: 500, currency: 'AED' },
};

/** The calendar month `at` falls in, `YYYY-MM`, in the workspace's time zone. */
export const monthIn = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).format(at);

/** The number above which a counted unit is overage; null when none applies (no quota held, unlimited, or the pilot). */
export const quotaOf = (entitlement: Entitlement | undefined): number | null =>
  entitlement?.kind === 'quota' && entitlement.value !== 'unlimited' ? entitlement.value : null;
