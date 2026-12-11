import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { SubscriptionConsole } from '@credalent/billing';
import { createSubscriptions } from '@credalent/billing/composition';
import { getDb } from './db';

/**
 * Workspace subscriptions and a complimentary Plus (AIV-P5-028), built with how a workspace or an account is found to
 * exist (the console's metadata reads and identity live in server/operator.ts, ADR-012 point 6, which keeps the one
 * instance). Reads and changes go through server/operator.ts, behind the operator policy; no assessment or ranking code
 * reads them (AGENTS.md 1.8).
 */
export const createConsoleSubscriptions = (exists: {
  workspaceExists(id: string): Promise<boolean>;
  accountExists(id: string): Promise<boolean>;
}): SubscriptionConsole => createSubscriptions(getDb(), createAudit(getDb()), exists);
