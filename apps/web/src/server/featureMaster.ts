import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { FeatureMasterContract } from '@credalent/billing';
import { createFeatureMaster } from '@credalent/billing/composition';
import { getDb } from './db';

let master: FeatureMasterContract | undefined;
/**
 * The feature master (AIV-P5-039). Reads and changes go through server/operator.ts, behind the operator policy; no
 * assessment or ranking code reads it (AGENTS.md 1.8).
 */
export const getFeatureMaster = (): FeatureMasterContract =>
  (master ??= createFeatureMaster(getDb(), createAudit(getDb())));
