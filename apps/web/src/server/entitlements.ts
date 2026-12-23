import 'server-only';
import type { UsageContract, WorkspaceEntitlementsContract } from '@credalent/billing';
import { createEntitlements, createUsage } from '@credalent/billing/composition';
import { settingsAsSystem } from '@credalent/workspaces/composition';
import { cache } from 'react';
import { clock } from './clock';
import { getSideDb } from './db';
import { pilotMode } from './flags';

// The side pool: a guard asks while its action holds one of the main pool's transactions (AIV-P1-552).
let entitlements: WorkspaceEntitlementsContract | undefined;
/**
 * The entitlement check (AIV-P5-042), never kept past a request. React `cache` memoises during one render only, so the
 * action and route guards (features.ts) keep their own read for the request.
 */
export const getWorkspaceEntitlements = (): WorkspaceEntitlementsContract =>
  (entitlements ??= createEntitlements(getSideDb(), { pilot: pilotMode(), now: clock, memo: cache }));

let usage: UsageContract | undefined;
/** The monthly meters (AIV-P5-045), on the side pool: what `check` is asked about as `used`. */
export const getUsage = (): UsageContract =>
  (usage ??= createUsage(getSideDb(), {
    pilot: pilotMode(),
    now: clock,
    timeZoneOf: async (tx, workspaceId) => (await settingsAsSystem(tx, workspaceId)).timeZone,
  }));
