// The Free and Plus comparison (AIV-P4-003). Pure: no React, no I/O (ADR-003). One list, so both columns come from it.
import type { PlusFeature } from '@credalent/billing';

export type PlanState = 'visitor' | 'free' | 'plus';

/**
 * What a column holds in a row: a tick, "Not included", the Free CV check's limit, or "Still being built" (AIV-P1-802):
 * no Plus tool exists yet, so this page does not sell it (PLUS_ON_SALE).
 */
export type PlanCell = 'included' | 'none' | 'limited' | 'building';

type PlanRow = { key: PlusFeature | 'browse' | 'status'; free: PlanCell; plus: PlanCell };

const both = (key: PlanRow['key']): PlanRow => ({ key, free: 'included', plus: 'included' });
const plusOnly = (key: PlusFeature): PlanRow => ({ key, free: 'none', plus: 'building' });

/** In the artboard's order. Plans.test.tsx fails when a Plus feature has no row. */
export const PLAN_ROWS: readonly PlanRow[] = [
  both('browse'),
  both('status'),
  { key: 'unlimited_cv_checks', free: 'limited', plus: 'building' },
  plusOnly('portfolio'),
  plusOnly('tailored_cv'),
  plusOnly('gap_report'),
  plusOnly('attach_from_portfolio'),
  plusOnly('interview_prep'),
  plusOnly('ranked_alerts'),
  plusOnly('feedback'),
];
