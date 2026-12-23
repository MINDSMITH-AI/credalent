import 'server-only';
import type { WorkspaceEntitlementsContract } from '@credalent/billing';
import { createEntitlements } from '@credalent/billing/composition';
import { cache } from 'react';
import { getDb } from './db';
import { pilotMode } from './flags';

let entitlements: WorkspaceEntitlementsContract | undefined;
/**
 * The entitlement check (AIV-P5-042), never kept past a request. React `cache` memoises during one render only: a route
 * handler or server action reads on every call. No page or action asks it yet (AIV-P5-043).
 */
export const getWorkspaceEntitlements = (): WorkspaceEntitlementsContract =>
  (entitlements ??= createEntitlements(getDb(), { pilot: pilotMode(), memo: cache }));
