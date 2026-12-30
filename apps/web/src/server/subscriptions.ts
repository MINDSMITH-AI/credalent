import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { SubscriptionConsole } from '@credalent/billing';
import { createSubscriptions } from '@credalent/billing/composition';
import { endTrialAsSystem, restoreTrialAsSystem } from '@credalent/workspaces/composition';
import { clock } from './clock';
import { getDb } from './db';

/**
 * Workspace subscriptions and a complimentary Plus (AIV-P5-028), built with how a workspace or an account is found to
 * exist (the console's metadata reads and identity live in server/operator.ts, ADR-012 point 6, which keeps the one
 * instance). Reads and changes go through server/operator.ts, behind the operator policy; no assessment or ranking code
 * reads them (AGENTS.md 1.8).
 */
export const createConsoleSubscriptions = (reads: {
  workspaceExists(id: string): Promise<boolean>;
  accountExists(id: string): Promise<boolean>;
  seatsInUse(id: string): Promise<number>;
}): SubscriptionConsole =>
  // Subscribing ends the workspace's trial, in the subscription's own transaction (AIV-P5-057).
  createSubscriptions(
    getDb(),
    createAudit(getDb()),
    { ...reads, onSubscribed: endTrialAsSystem, restoreTrial: restoreTrialAsSystem },
    clock,
  );
