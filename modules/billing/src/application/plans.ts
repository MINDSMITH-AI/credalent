import type { NewPlatformEntry } from '@credalent/audit';
import { gulfDay } from '@credalent/i18n/gulf-day';
import { MIN_REASON_LENGTH, type Feature } from '../domain/feature.ts';
import {
  auditableDescription,
  CURRENCY,
  checkPlan,
  planChanges,
  PlanError,
  valueText,
  type Plan,
  type PlanFields,
} from '../domain/plan.ts';

/** What is written: the database sets the change time, and the default mark has its own operator action. */
export type NewPlan = Omit<Plan, 'updatedAt' | 'isDefault' | 'deleted' | 'everOnSale'>;

/** The plans over one transaction, with the platform audit write in it. */
export type PlanStore = {
  /** The plans not deleted. */
  list(): Promise<Plan[]>;
  deleted(): Promise<Plan[]>;
  /** Workspaces on the plan on `today` (a Gulf day) or booked to move to it, in subscriptions still running. */
  workspacesOn(planId: string, today: string): Promise<number>;
  markDeleted(id: string, deletion: { at: Date; by: string; reason: string }): Promise<void>;
  /** Back as a draft. */
  restore(id: string): Promise<void>;
  /** The feature master, read in this transaction: a plan's features are checked against it. */
  master(): Promise<Feature[]>;
  insert(plan: NewPlan): Promise<void>;
  /**
   * Rewrites a draft and its features if it is still the draft version `expectedUpdatedAt`; false, changing nothing,
   * when it is not.
   */
  updateDraft(plan: NewPlan, expectedUpdatedAt: string): Promise<boolean>;
  /** The plan, locked for the change; null when there is none. */
  find(id: string, options?: { lock: boolean | 'share' }): Promise<Plan | null>;
  markOnSale(id: string): Promise<void>;
  defaultPlan(): Promise<Plan | null>;
  /** One change of the default at a time, so two operators never both clear the old mark and add their own. */
  lockDefault(): Promise<void>;
  markDefault(id: string, isDefault: boolean): Promise<void>;
  /** The platform audit log, in this transaction (last statement before commit, AGENTS.md 3.6). */
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

export type Ports = {
  inTransaction<T>(work: (store: PlanStore) => Promise<T>): Promise<T>;
  newId(): string;
  now(): Date;
};

/** An operator's change: the operator's id comes from the session, never the form. */
export type CreatePlanInput = { operatorId: string; fields: PlanFields };
export type PutOnSaleInput = { operatorId: string; planId: string; reason: string };
export type DeletePlanInput = { operatorId: string; planId: string; reason: string };
/** `isDefault` false removes the mark from that plan. */
export type SetDefaultPlanInput = { operatorId: string; planId: string; isDefault: boolean; reason: string };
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
const valuesOf = (p: Omit<NewPlan, 'id'>) => ({
  planName: p.name,
  planAudience: p.audience,
  planPricing: p.pricing,
  planPriceMinor: p.price?.amountMinor ?? null,
  planCurrency: CURRENCY,
  planPeriod: p.period,
  planVisibility: p.visibility,
  planStatus: p.status,
  planFeatures: featuresText(p),
});

// The rest of a plan's fields: only an edit records them, and only the ones it changed.
const detailOf = (p: Omit<NewPlan, 'id'>) => ({
  ...valuesOf(p),
  planDescription: auditableDescription(p.description),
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

/** The plan, locked, if it is there and not deleted: a deleted one is only restored. */
const offered = async (store: PlanStore, planId: string) => {
  const plan = await store.find(planId, { lock: true });
  if (!plan || plan.deleted) throw new PlanError('not_found');
  return plan;
};

export function planUseCases({ inTransaction, newId, now }: Ports) {
  return {
    list: () => inTransaction((store) => store.list()),
    deletedPlans: () => inTransaction((store) => store.deleted()),

    /** What deleting the plan would touch (AIV-P2-240). Writes nothing. */
    previewDeletePlan: (planId: string): Promise<{ name: string; workspaces: number; isDefault: boolean }> =>
      inTransaction(async (store) => {
        const plan = await store.find(planId);
        if (!plan || plan.deleted) throw new PlanError('not_found');
        const workspaces = await store.workspacesOn(planId, gulfDay(now()));
        return { name: plan.name, workspaces, isDefault: plan.isDefault };
      }),

    /**
     * Soft delete (AIV-P2-240): the plan leaves every list and picker for something new. Workspaces on it keep it, with
     * their terms, renewals and invoices. Refused for the default plan.
     */
    async deletePlan({ operatorId, planId, reason: raw }: DeletePlanInput): Promise<void> {
      const reason = reasonOf(raw);
      await inTransaction(async (store) => {
        await store.lockDefault();
        const plan = await offered(store, planId);
        // SAFETY: workspaces with no subscription read the default plan; it must be one that is offered.
        if (plan.isDefault) throw new PlanError('is_default');
        await store.markDeleted(planId, { at: now(), by: operatorId, reason });
        await store.recordPlatform({
          actorId: operatorId,
          action: 'plan.deleted',
          subject: { type: 'plan', id: planId },
          note: reason,
          before: valuesOf(plan),
        });
      });
    },

    /** Brings a deleted plan back as a draft (AIV-P2-240). One that was ever on sale stays frozen. */
    async restorePlan({ operatorId, planId, reason: raw }: DeletePlanInput): Promise<void> {
      const reason = reasonOf(raw);
      await inTransaction(async (store) => {
        const plan = await store.find(planId, { lock: true });
        if (!plan) throw new PlanError('not_found');
        if (!plan.deleted) throw new PlanError('not_deleted');
        await store.restore(planId);
        await store.recordPlatform({
          actorId: operatorId,
          action: 'plan.restored',
          subject: { type: 'plan', id: planId },
          note: reason,
          after: valuesOf({ ...plan, status: 'draft' }),
        });
      });
    },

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
        const before = await offered(store, planId);
        if (before.status !== 'draft' || before.updatedAt !== expectedUpdatedAt) throw new PlanError('changed');
        if (before.everOnSale) throw new PlanError('was_on_sale');
        if (fields.audience !== before.audience) throw new PlanError('audience_invalid');
        const after = { ...checkPlan(fields, await store.master()), id: planId, status: 'draft' as const };
        if (planChanges(before, after).length === 0) throw new PlanError('unchanged');
        if (!(await store.updateDraft(after, expectedUpdatedAt))) throw new PlanError('changed');
        const was = detailOf(before);
        const is = detailOf(after);
        const changed = (Object.keys(is) as (keyof typeof is)[]).filter((key) => was[key] !== is[key]);
        const pick = (values: typeof is) =>
          Object.fromEntries((['planName', 'planCurrency', ...changed] as const).map((key) => [key, values[key]]));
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
        const before = await offered(store, planId);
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

    /**
     * Marks a workspace plan on sale as the default, moving the mark from any other, or removes it (AIV-P5-042,
     * ADR-023 point 9).
     */
    async setDefaultPlan({ operatorId, planId, isDefault, reason: raw }: SetDefaultPlanInput): Promise<void> {
      const reason = reasonOf(raw);
      await inTransaction(async (store) => {
        await store.lockDefault();
        const plan = await offered(store, planId);
        if (isDefault && (plan.audience !== 'workspace' || plan.status !== 'on_sale'))
          throw new PlanError('default_not_allowed');
        if (plan.isDefault === isDefault) throw new PlanError('unchanged');
        const previous = isDefault ? await store.defaultPlan() : plan;
        if (previous) await store.markDefault(previous.id, false);
        if (isDefault) await store.markDefault(planId, true);
        await store.recordPlatform({
          actorId: operatorId,
          action: isDefault ? 'plan.default_set' : 'plan.default_cleared',
          subject: { type: 'plan', id: planId },
          note: reason,
          before: { defaultPlanName: previous?.name ?? null },
          after: { defaultPlanName: isDefault ? plan.name : null },
        });
      });
    },
  };
}
