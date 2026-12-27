import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { SalesReads } from '@credalent/billing';
import { createSalesReads } from '@credalent/billing/composition';
import type { BusinessRecordsContract } from '@credalent/ops';
import { createBusinessRecords } from '@credalent/ops/composition';
import { clock } from './clock';
import { getDb } from './db';

// The business dashboard's records (AIV-P2-222). The console reads and saves them through server/operator.ts, behind the
// operator policy; the public pages only count a visit or a sign-up. Assessment and ranking never read them (AGENTS.md 1.8).
let records: BusinessRecordsContract | undefined;
export const getBusinessRecords = (): BusinessRecordsContract =>
  (records ??= createBusinessRecords(getDb(), createAudit(getDb()), clock));

let sales: SalesReads | undefined;
export const getSalesReads = (): SalesReads => (sales ??= createSalesReads(getDb()));
