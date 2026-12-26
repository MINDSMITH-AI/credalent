// The Free and Plus comparison (AIV-P4-003). Pure: no React, no I/O (ADR-003). One list, so both columns come from it.
import type { PlusFeature } from '@credalent/billing';

export type PlanState = 'visitor' | 'free' | 'plus';

/** What a column holds in a row: a tick, "Not included", or the row's own words (only the CV check has a limit). */
export type PlanCell = 'included' | 'none' | 'limited';

type PlanRow = { key: PlusFeature | 'browse' | 'status'; free: PlanCell; plus: PlanCell };

const both = (key: PlanRow['key']): PlanRow => ({ key, free: 'included', plus: 'included' });
const plusOnly = (key: PlusFeature): PlanRow => ({ key, free: 'none', plus: 'included' });

/** In the artboard's order. plans.test.tsx fails when a Plus feature has no row. */
export const PLAN_ROWS: readonly PlanRow[] = [
  both('browse'),
  both('status'),
  { key: 'unlimited_cv_checks', free: 'limited', plus: 'limited' },
  plusOnly('portfolio'),
  plusOnly('tailored_cv'),
  plusOnly('gap_report'),
  plusOnly('attach_from_portfolio'),
  plusOnly('interview_prep'),
  plusOnly('ranked_alerts'),
  plusOnly('feedback'),
];

/** The payment page (AIV-P4-004). */
export const PLUS_CHECKOUT = '/candidates/plus/checkout';
