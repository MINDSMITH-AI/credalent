import { log } from '@credalent/observability';
import {
  answerFor,
  pilotEntitlements,
  subscriptionRuns,
  workspaceEntitlements,
  type Entitlement,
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

/** What a workspace's own plan page shows (AIV-P5-080): the plan it reads and what that gives. No price of the plan. */
export type PlanInForce = {
  /** Null while no plan is marked as the default one (ADR-023 point 9). */
  name: string | null;
  /** False with no running subscription: the plan is the default one. */
  subscribed: boolean;
  /** Every feature of the master, in its order, with the label an operator gave it. */
  features: { key: string; label: string; entitlement: Entitlement }[];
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
  const read = (workspaceId: string) =>
    inTransaction(async (store) => {
      const at = now();
      const stored = await store.subscription(workspaceId);
      const subscription = stored && subscriptionRuns(stored, at) ? stored : null;
      const plan = subscription ? await store.plan(subscription.planId) : await store.defaultPlan();
      // A running subscription's plan is a foreign key: missing is corrupt, never "no default marked" (which grants all).
      if (subscription && !plan) throw new Error('subscription without its plan');
      const master = await store.master();
      return { plan, subscription, master, all: workspaceEntitlements({ master, plan, subscription, now: at }) };
    });
  const entitlementsFor = memo(async (workspaceId) => (pilot ? pilotEntitlements() : (await read(workspaceId)).all));

  return {
    entitlementsFor,
    async planInForce(workspaceId: string): Promise<PlanInForce | null> {
      if (pilot) return null;
      const { plan, subscription, master, all } = await read(workspaceId);
      return {
        name: plan?.name ?? null,
        subscribed: subscription !== null,
        features: master.map(({ key, label }) => ({ key, label, entitlement: all[key as FeatureKey] })),
      };
    },
    async check(workspaceId: string, key: FeatureKey, used?: number): Promise<EntitlementAnswer> {
      const all = await entitlementsFor(workspaceId);
      const entitlement = Object.hasOwn(all, key) ? all[key] : undefined;
      // The key only, never who asked (ADR-023 point 2).
      if (!entitlement) log.warn({ area: 'billing', key }, 'unknown feature key refused');
      return answerFor(entitlement, used);
    },
  };
}
