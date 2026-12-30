import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { PlanContract } from '@credalent/billing';
import { createPlans } from '@credalent/billing/composition';
import { clock } from './clock';
import { getDb } from './db';

let plans: PlanContract | undefined;
/**
 * Plans (AIV-P5-027). Reads and changes go through server/operator.ts, behind the operator policy; no assessment or
 * ranking code reads them (AGENTS.md 1.8).
 */
export const getPlans = (): PlanContract => (plans ??= createPlans(getDb(), createAudit(getDb()), clock));
