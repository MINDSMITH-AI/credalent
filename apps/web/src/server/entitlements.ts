import 'server-only';
import type { WorkspaceEntitlementsContract } from '@credalent/billing';
import { createEntitlements } from '@credalent/billing/composition';
import { cache } from 'react';
import { getSideDb } from './db';
import { pilotMode } from './flags';

// The side pool: a guard asks while its action holds one of the main pool's transactions (AIV-P1-552).
let entitlements: WorkspaceEntitlementsContract | undefined;
/**
 * The entitlement check (AIV-P5-042), never kept past a request. React `cache` memoises during one render only, so the
 * action and route guards (features.ts) keep their own read for the request.
 */
export const getWorkspaceEntitlements = (): WorkspaceEntitlementsContract =>
  (entitlements ??= createEntitlements(getSideDb(), { pilot: pilotMode(), memo: cache }));
