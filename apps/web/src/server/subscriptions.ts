import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { SubscriptionConsole } from '@credalent/billing';
import { createSubscriptions } from '@credalent/billing/composition';
import { getDb } from './db';

let subscriptions: SubscriptionConsole | undefined;
/**
 * Workspace subscriptions and a complimentary Plus (AIV-P5-028). Reads and changes go through server/operator.ts, behind
 * the operator policy, which passes how a workspace or an account is found to exist (the console's metadata reads and
 * identity live there, ADR-012 point 6); no assessment or ranking code reads them (AGENTS.md 1.8).
 */
export const getSubscriptions = (exists: {
  workspaceExists(id: string): Promise<boolean>;
  accountExists(id: string): Promise<boolean>;
}): SubscriptionConsole => (subscriptions ??= createSubscriptions(getDb(), createAudit(getDb()), exists));
