import type { NewPlatformEntry } from '@credalent/audit';
import { MIN_REASON_LENGTH, type Feature } from '../domain/feature.ts';
import { checkPlan, PlanError, type FeatureValue, type Plan, type PlanFields } from '../domain/plan.ts';

/** The plans over one transaction, with the platform audit write in it. */
export type PlanStore = {
  list(): Promise<Plan[]>;
  /** The feature master, read in this transaction: a plan's features are checked against it. */
  master(): Promise<Feature[]>;
  insert(plan: Plan): Promise<void>;
  /** The plan, locked for the change; null when there is none. */
  find(id: string, options?: { lock: boolean }): Promise<Plan | null>;
  markOnSale(id: string): Promise<void>;
  /** The platform audit log, in this transaction (last statement before commit, AGENTS.md 3.6). */
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

export type Ports = { inTransaction<T>(work: (store: PlanStore) => Promise<T>): Promise<T>; newId(): string };

/** An operator's change: the operator's id comes from the session, never the form. */
export type CreatePlanInput = { operatorId: string; fields: PlanFields };
export type PutOnSaleInput = { operatorId: string; planId: string; reason: string };

const valueText = (v: FeatureValue) =>
  v.kind === 'number'
    ? String(v.value)
    : v.kind === 'addon'
      ? `addon ${v.price.amountMinor} ${v.price.currency}`
      : v.kind;

/** Every feature's value, by key, as one audit string: the plan's own Members and Live jobs first, then the rest by key. */
const featuresText = (p: Plan) =>
  [
    ...(p.audience === 'workspace' ? [`core.members=${p.membersIncluded}`, `core.jobs=${p.liveJobs}`] : []),
    ...Object.entries(p.features)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${valueText(value)}`),
  ].join(', ');

// Platform audit values are strings, numbers and booleans only. The price is the exact amount in minor units.
const valuesOf = (p: Plan) => ({
  planName: p.name,
  planAudience: p.audience,
  planPriceMinor: p.price.amountMinor,
  planCurrency: p.price.currency,
  planPeriod: p.period,
  planVisibility: p.visibility,
  planStatus: p.status,
  planFeatures: featuresText(p),
});

export function planUseCases({ inTransaction, newId }: Ports) {
  return {
    list: () => inTransaction((store) => store.list()),

    /** Saves a draft: nobody can buy it until it is put on sale. Returns the plan's id. */
    async createPlan({ operatorId, fields }: CreatePlanInput): Promise<string> {
      const id = newId();
      await inTransaction(async (store) => {
        const plan: Plan = { ...checkPlan(fields, await store.master()), id, status: 'draft' };
        await store.insert(plan);
        await store.recordPlatform({
          actorId: operatorId,
          action: 'plan.created',
          subject: { type: 'plan', id: plan.id },
          after: valuesOf(plan),
        });
      });
      return id;
    },

    async putOnSale({ operatorId, planId, reason: raw }: PutOnSaleInput): Promise<void> {
      const reason = raw.trim();
      if (reason.length < MIN_REASON_LENGTH) throw new PlanError('reason_required');
      await inTransaction(async (store) => {
        const before = await store.find(planId, { lock: true });
        if (!before) throw new PlanError('not_found');
        if (before.status !== 'draft') throw new PlanError('not_a_draft');
        // shortcut: the plan is not re-checked against the master, so a draft saved before a feature was added goes on sale
        // without its value and can never gain it; re-check once a draft can be edited (#1407).
        await store.markOnSale(planId);
        await store.recordPlatform({
          actorId: operatorId,
          action: 'plan.put_on_sale',
          subject: { type: 'plan', id: planId },
          note: reason,
          before: valuesOf(before),
          after: valuesOf({ ...before, status: 'on_sale' }),
        });
      });
    },
  };
}
