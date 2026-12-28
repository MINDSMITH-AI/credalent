import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { RoleRequestsContract } from '@credalent/ops';
import { createRoleRequests } from '@credalent/ops/composition';
import { clock } from './clock';
import { getDb } from './db';

let requests: RoleRequestsContract | undefined;
/** The website's role requests (AIV-P5-016). The contract checks no role: console callers check the policy first. */
export const getRoleRequests = (): RoleRequestsContract =>
  (requests ??= createRoleRequests(getDb(), createAudit(getDb()), clock));

/** The same store inside a transaction the caller holds. */
export const roleRequestsIn = (tx: Parameters<typeof createRoleRequests>[0]): RoleRequestsContract =>
  createRoleRequests(tx, createAudit(getDb()), clock);
