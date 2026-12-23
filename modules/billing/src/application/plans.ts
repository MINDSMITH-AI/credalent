import type { NewPlatformEntry } from '@credalent/audit';
import { MIN_REASON_LENGTH, type Feature } from '../domain/feature.ts';
import { checkPlan, planChanges, PlanError, valueText, type Plan, type PlanFields } from '../domain/plan.ts';

/** The plans over one transaction, with the platform audit write in it. */
export type PlanStore = {
  list(): Promise<Plan[]>;
  /** The feature master, read in this transaction: a plan's features are checked against it. */
  master(): Promise<Feature[]>;
  insert(plan: Omit<Plan, 'updatedAt'>): Promise<void>;
  /**
   * Rewrites a draft and its features if it is still the draft version `expectedUpdatedAt`; false, changing nothing,
   * when it is not.
   */
  updateDraft(plan: Omit<Plan, 'updatedAt'>, expectedUpdatedAt: string): Promise<boolean>;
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
/** `expectedUpdatedAt` is the `updatedAt` of the plan the operator's form was opened on. */
export type EditDraftPlanInput = {
  operatorId: string;
  planId: string;
  expectedUpdatedAt: string;
  fields: PlanFields;
  reason: string;
};

/** Every feature's value, by key, as one audit string: the plan's own Members and Live jobs first, then the rest by key. */
const featuresText = (p: PlanFields) =>
  [
    ...(p.audience === 'workspace' ? [`core.members=${p.membersIncluded}`, `core.jobs=${p.liveJobs}`] : []),
    ...Object.entries(p.features)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${valueText(value)}`),
  ].join(', ');

// Platform audit values are strings, numbers and booleans only. Every amount is the exact one in minor units.
const valuesOf = (p: Omit<Plan, 'id' | 'updatedAt'>) => ({
  planName: p.name,
  planAudience: p.audience,
  planPricing: p.pricing,
  planPriceMinor: p.price?.amountMinor ?? null,
  planCurrency: p.price?.currency ?? null,
  planPeriod: p.period,
  planVisibility: p.visibility,
  planStatus: p.status,
  planFeatures: featuresText(p),
});

// The rest of a plan's fields: only an edit records them, and only the ones it changed.
// shortcut: a description holding an email address or a phone number is refused by the platform log, so that edit fails
// whole; marketing copy has no reason to hold one. Check it in `checkPlan` if an operator ever meets it.
const detailOf = (p: Omit<Plan, 'id' | 'updatedAt'>) => ({
  ...valuesOf(p),
  planDescription: p.description,
  planYearlyPriceMinor: p.yearlyPrice?.amountMinor ?? null,
  planVat: p.vat,
  planTrialDays: p.trialDays,
  planMembers: p.membersIncluded,
  planLiveJobs: p.liveJobs,
  planExtraMemberMinor: p.extraMember?.amountMinor ?? null,
  planEligibility: p.eligibility,
  planEndsAfterMonths: p.endsAfterMonths,
  planOnSaleFrom: p.onSaleFrom,
});

const reasonOf = (raw: string) => {
  const reason = raw.trim();
  if (reason.length < MIN_REASON_LENGTH) throw new PlanError('reason_required');
  return reason;
};

export function planUseCases({ inTransaction, newId }: Ports) {
  return {
    list: () => inTransaction((store) => store.list()),

    /** Saves a draft: nobody can buy it until it is put on sale. Returns the plan's id. */
    async createPlan({ operatorId, fields }: CreatePlanInput): Promise<string> {
      const id = newId();
      await inTransaction(async (store) => {
        const plan = { ...checkPlan(fields, await store.master()), id, status: 'draft' as const };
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

    /**
     * Changes a draft's content (AIV-P5-077), checked as a new plan is. The plan is locked first, so putting it on sale
     * and editing it run one after the other. Who buys it never changes.
     */
    async editDraftPlan({ operatorId, planId, expectedUpdatedAt, fields, reason: raw }: EditDraftPlanInput) {
      const reason = reasonOf(raw);
      await inTransaction(async (store) => {
        const before = await store.find(planId, { lock: true });
        if (!before) throw new PlanError('not_found');
        if (before.status !== 'draft' || before.updatedAt !== expectedUpdatedAt) throw new PlanError('changed');
        if (fields.audience !== before.audience) throw new PlanError('audience_invalid');
        const after = { ...checkPlan(fields, await store.master()), id: planId, status: 'draft' as const };
        if (planChanges(before, after).length === 0) throw new PlanError('unchanged');
        if (!(await store.updateDraft(after, expectedUpdatedAt))) throw new PlanError('changed');
        const was = detailOf(before);
        const is = detailOf(after);
        const changed = (Object.keys(is) as (keyof typeof is)[]).filter((key) => was[key] !== is[key]);
        const pick = (values: typeof is) =>
          Object.fromEntries((['planName', ...changed] as const).map((key) => [key, values[key]]));
        await store.recordPlatform({
          actorId: operatorId,
          action: 'plan.edited',
          subject: { type: 'plan', id: planId },
          note: reason,
          before: pick(was),
          after: pick(is),
        });
      });
    },

    async putOnSale({ operatorId, planId, reason: raw }: PutOnSaleInput): Promise<void> {
      const reason = reasonOf(raw);
      await inTransaction(async (store) => {
        const before = await store.find(planId, { lock: true });
        if (!before) throw new PlanError('not_found');
        if (before.status !== 'draft') throw new PlanError('not_a_draft');
        // shortcut: the plan is not re-checked against the master, so a draft saved before a feature was added goes on sale
        // without its value unless an operator edits it first (an edit checks it); re-check here if that happens.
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
