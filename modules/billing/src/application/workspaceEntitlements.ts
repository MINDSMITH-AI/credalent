import { log } from '@credalent/observability';
import {
  answerFor,
  pilotEntitlements,
  subscriptionRuns,
  workspaceEntitlements,
  type EntitlementAnswer,
  type EntitlementSubscription,
  type FeatureKey,
  type WorkspaceEntitlements,
} from '../domain/entitlements.ts';
import type { Feature } from '../domain/feature.ts';
import type { Plan } from '../domain/plan.ts';

/** The reads of one calculation, over one transaction. */
export type EntitlementStore = {
  subscription(workspaceId: string): Promise<EntitlementSubscription | null>;
  plan(id: string): Promise<Plan | null>;
  defaultPlan(): Promise<Plan | null>;
  master(): Promise<Feature[]>;
};

type Read = (workspaceId: string) => Promise<WorkspaceEntitlements>;

export type EntitlementPorts = {
  inTransaction<T>(work: (store: EntitlementStore) => Promise<T>): Promise<T>;
  pilot: boolean;
  now(): Date;
  /** Wraps the read so one request works it out once (ADR-023 point 4). Never a memo that outlives a request. */
  memo?: (read: Read) => Read;
};

export function entitlementUseCases({ inTransaction, pilot, now, memo = (read) => read }: EntitlementPorts) {
  const entitlementsFor = memo(async (workspaceId) => {
    if (pilot) return pilotEntitlements();
    return inTransaction(async (store) => {
      const at = now();
      const stored = await store.subscription(workspaceId);
      const subscription = stored && subscriptionRuns(stored, at) ? stored : null;
      const plan = subscription ? await store.plan(subscription.planId) : await store.defaultPlan();
      // A running subscription's plan is a foreign key: missing is corrupt, never "no default marked" (which grants all).
      if (subscription && !plan) throw new Error('subscription without its plan');
      return workspaceEntitlements({ master: await store.master(), plan, subscription, now: at });
    });
  });

  return {
    entitlementsFor,
    async check(workspaceId: string, key: FeatureKey, used?: number): Promise<EntitlementAnswer> {
      const all = await entitlementsFor(workspaceId);
      const entitlement = Object.hasOwn(all, key) ? all[key] : undefined;
      // The key only, never who asked (ADR-023 point 2).
      if (!entitlement) log.warn({ area: 'billing', key }, 'unknown feature key refused');
      return answerFor(entitlement, used);
    },
  };
}
