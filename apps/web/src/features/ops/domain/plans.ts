// Plans and pricing, and the "Create a plan" form (AIV-P5-027). Pure: no React, no I/O (ADR-003).
import {
  checkPlan,
  CURRENCY,
  MIN_REASON_LENGTH,
  PLAN_ROW_FEATURES,
  PLAN_AUDIENCES,
  PLAN_ELIGIBILITY,
  PLAN_PERIODS,
  PLAN_VAT,
  PLAN_VISIBILITY,
  PlanError,
  TRIAL_DAYS,
  CANDIDATE_PERIODS,
  displayStatus,
  WORKSPACE_PERIODS,
  type Feature,
  type FeatureValue,
  type Money,
  type Plan,
  type PlanAudience,
  type PlanErrorCode,
  type PlanFields,
  type PlanPeriod,
} from '@credalent/billing';
import { z } from 'zod';

export { CANDIDATE_PERIODS, displayStatus, PLAN_ELIGIBILITY, PLAN_VAT, PLAN_VISIBILITY, TRIAL_DAYS, WORKSPACE_PERIODS };
export type { Feature, FeatureValue, Plan, PlanAudience, PlanErrorCode, PlanFields, PlanPeriod };

const money = z
  .object({ amountMinor: z.number().int().min(0).max(100_000_000), currency: z.literal(CURRENCY) })
  .strict();
const day = z.iso.date();
// Strict, and a number is any number: whether it fits the feature's type is the shared rule's to say, with the feature's key.
const featureValue = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('number'), value: z.number() }).strict(),
  z.object({ kind: z.literal('off') }).strict(),
  z.object({ kind: z.literal('on') }).strict(),
  z.object({ kind: z.literal('addon'), price: money }).strict(),
]);

/** The request of "Save as draft", checked again on the server. Strict: a field it does not know is refused. */
export const createPlanSchema = z
  .object({
    audience: z.enum(PLAN_AUDIENCES),
    name: z.string().trim().min(1).max(60),
    description: z.string().trim().min(1).max(160),
    price: money,
    yearlyPrice: money.nullable(),
    period: z.enum(PLAN_PERIODS),
    vat: z.enum(PLAN_VAT),
    trialDays: z.number().int().nullable(),
    membersIncluded: z.number().int().nullable(),
    liveJobs: z.number().int().nullable(),
    extraMember: money.nullable(),
    eligibility: z.enum(PLAN_ELIGIBILITY).nullable(),
    endsAfterMonths: z.number().int().nullable(),
    onSaleFrom: day.nullable(),
    visibility: z.enum(PLAN_VISIBILITY),
    features: z.record(z.string(), featureValue),
  })
  .strict();
export type CreatePlanRequest = z.input<typeof createPlanSchema>;

/** The request of "Put on sale": the plan and the reason. The reason's length is checked by the use case (`reason_required`). */
export const putOnSaleSchema = z.object({ planId: z.uuid(), reason: z.string().trim().max(500) }).strict();
export type PutOnSaleRequest = z.input<typeof putOnSaleSchema>;

/** What the server actions answer: an expected refusal is a code, never a thrown message. */
export type CreatePlanResult = { ok: true; id: string } | { ok: false; error: PlanErrorCode; featureKey?: string };
export type PutOnSaleResult = { ok: true } | { ok: false; error: PlanErrorCode };

export const reasonReady = (reason: string) => reason.trim().length >= MIN_REASON_LENGTH;

/** "1,450" or "29.50" in AED to integer fils; null when it is not an amount with at most two decimals. */
export function parseAed(text: string): number | null {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text.trim().replaceAll(',', ''));
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null;
}

/** The form's text fields; every number is typed text until it is checked. */
export type PlanFormValues = {
  audience: PlanAudience;
  name: string;
  description: string;
  price: string;
  yearlyPrice: string;
  period: PlanPeriod;
  vat: (typeof PLAN_VAT)[number];
  trial: string;
  members: string;
  liveJobs: string;
  extraMember: string;
  eligibility: (typeof PLAN_ELIGIBILITY)[number];
  endsAfter: '12' | 'none';
  onSaleFrom: string;
  visibility: (typeof PLAN_VISIBILITY)[number];
  /** By feature key: a number's text for a limit or a quota, `off`, `on` or `addon` for a switch. */
  features: Record<string, string>;
  /** An add-on's price in AED, by feature key, as typed. */
  addonPrices: Record<string, string>;
};

/** The features a plan sets one by one: the master's, but Members and Live jobs, which are the plan's own fields. */
export const planFeaturesOf = (master: readonly Feature[]) =>
  master.filter((feature) => !(PLAN_ROW_FEATURES as readonly string[]).includes(feature.key));
const isNumeric = (feature: Feature) => feature.type === 'limit' || feature.type === 'monthly_quota';

export const emptyForm = (audience: PlanAudience, master: readonly Feature[]): PlanFormValues => ({
  audience,
  name: '',
  description: '',
  price: '',
  yearlyPrice: '',
  period: 'monthly',
  vat: audience === 'workspace' ? 'excluded' : 'included',
  trial: '0',
  members: '',
  liveJobs: '',
  extraMember: '',
  eligibility: 'verified_university_email',
  endsAfter: '12',
  onSaleFrom: '',
  visibility: 'public',
  features: Object.fromEntries(planFeaturesOf(master).map((feature) => [feature.key, isNumeric(feature) ? '' : 'off'])),
  addonPrices: {},
});

export type FormField = Exclude<keyof PlanFormValues, 'features' | 'addonPrices'>;
/** A refusal beside its field, or beside a feature (by key) of the feature list. */
export type FormErrors = Partial<Record<FormField, PlanErrorCode>> & { features?: Record<string, PlanErrorCode> };

// A typed value that is not a number goes on as NaN, which the shared rules refuse with the field's own code.
const aed = (text: string): Money => ({ amountMinor: parseAed(text) ?? Number.NaN, currency: CURRENCY });
const optionalAed = (text: string) => (text.trim() ? aed(text) : null);
const count = (text: string) => (text.trim() === '' ? null : /^\d{1,5}$/.test(text.trim()) ? Number(text) : Number.NaN);
// A limit or quota as typed: a whole number, with a minus sign allowed so the rule can say "Enter 0 or more".
const limit = (text: string) => (/^-?\d{1,9}$/.test(text.trim()) ? Number(text) : Number.NaN);

function featureValueOf(feature: Feature, v: PlanFormValues): FeatureValue {
  const text = v.features[feature.key] ?? '';
  if (isNumeric(feature)) return { kind: 'number', value: limit(text) };
  if (text === 'addon') return { kind: 'addon', price: aed(v.addonPrices[feature.key] ?? '') };
  return { kind: text === 'on' ? 'on' : 'off' };
}

const FIELD_OF: Record<string, FormField> = {
  name_required: 'name',
  description_required: 'description',
  audience_invalid: 'audience',
  price_invalid: 'price',
  yearlyPrice_invalid: 'yearlyPrice',
  period_invalid: 'period',
  vat_invalid: 'vat',
  trial_invalid: 'trial',
  members_invalid: 'members',
  liveJobs_invalid: 'liveJobs',
  extraMember_invalid: 'extraMember',
  eligibility_invalid: 'eligibility',
  endsAfter_invalid: 'endsAfter',
  onSaleFrom_invalid: 'onSaleFrom',
  visibility_invalid: 'visibility',
};

/** The field a refusal belongs to; null for one about the whole change (reason, not found, not a draft). */
export const fieldOf = (code: PlanErrorCode): FormField | null => FIELD_OF[code] ?? null;

/** The form as the fields the server takes. The workspace-only and candidate-only fields of the other audience are null. */
export function fieldsOf(v: PlanFormValues, master: readonly Feature[]): PlanFields {
  const workspace = v.audience === 'workspace';
  return {
    audience: v.audience,
    name: v.name,
    description: v.description,
    price: aed(v.price),
    yearlyPrice: v.period === 'monthly_and_yearly' ? aed(v.yearlyPrice) : null,
    period: v.period,
    vat: v.vat,
    trialDays: workspace ? Number(v.trial) : null,
    membersIncluded: workspace ? count(v.members) : null,
    liveJobs: workspace ? count(v.liveJobs) : null,
    extraMember: workspace ? optionalAed(v.extraMember) : null,
    eligibility: workspace ? null : v.eligibility,
    endsAfterMonths: workspace || v.endsAfter === 'none' ? null : 12,
    onSaleFrom: workspace || !v.onSaleFrom.trim() ? null : v.onSaleFrom.trim(),
    visibility: v.visibility,
    features: workspace
      ? Object.fromEntries(planFeaturesOf(master).map((feature) => [feature.key, featureValueOf(feature, v)]))
      : {},
  };
}

/**
 * The same rules the server applies (`checkPlan`), so the form and the server never disagree. Returns the checked fields,
 * or the first refusal: the rules stop at the first problem, and the operator fixes it and previews again.
 */
export function checkForm(
  v: PlanFormValues,
  master: readonly Feature[],
): { fields: PlanFields } | { errors: FormErrors } {
  try {
    return { fields: checkPlan(fieldsOf(v, master), master) };
  } catch (error) {
    if (!(error instanceof PlanError)) throw error;
    if (error.featureKey) return { errors: { features: { [error.featureKey]: error.code } } };
    const field = fieldOf(error.code);
    return { errors: field ? { [field]: error.code } : {} };
  }
}

/** How a plan reads to a person: the price as its amount and the rest, and what it includes. Built by `usePlanText`. */
export type PlanText = {
  price(plan: PlanFields): { amount: string; rest: string };
  includes(plan: PlanFields): string;
};

/** What a plan says about one feature, for the comparison table. */
export type FeatureCell =
  { kind: 'number'; value: number } | { kind: 'included' | 'not_included' | 'addon' | 'not_set' };

const [MEMBERS, LIVE_JOBS] = PLAN_ROW_FEATURES;

/** Members and Live jobs read the plan's own fields (stored once); every other feature reads what the plan stored. */
export function featureCell(plan: Plan, feature: Feature): FeatureCell {
  const own = feature.key === MEMBERS ? plan.membersIncluded : feature.key === LIVE_JOBS ? plan.liveJobs : undefined;
  if (own !== undefined) return own === null ? { kind: 'not_set' } : { kind: 'number', value: own };
  const value = plan.features[feature.key];
  if (!value) return { kind: 'not_set' };
  if (value.kind === 'number') return { kind: 'number', value: value.value };
  return { kind: value.kind === 'on' ? 'included' : value.kind === 'off' ? 'not_included' : 'addon' };
}

/** How many features a plan includes outright: switched on, or a limit or quota above 0. Add-ons are sold apart. */
export const includedFeatureCount = (plan: Pick<PlanFields, 'features'>) =>
  Object.values(plan.features).filter((v) => v.kind === 'on' || (v.kind === 'number' && v.value > 0)).length;

/** The create form's view model. */
export type PlanFormView = {
  text: PlanText;
  values: PlanFormValues;
  onChange: (field: FormField, value: string) => void;
  /** The features the form sets one by one (the master's, but Members and Live jobs), in the master's order. */
  features: Feature[];
  onFeatureChange: (key: string, value: string) => void;
  onAddonPriceChange: (key: string, value: string) => void;
  /** How many features the master holds: the form's note says all of them come from it. */
  masterCount: number;
  onAudienceChange: (audience: PlanAudience) => void;
  errors: FormErrors;
  /** `preview` shows the card buyers will see; `saved` after the draft is stored. */
  step: 'edit' | 'preview' | 'saved';
  /** The checked plan the preview shows; null while editing. */
  preview: PlanFields | null;
  onPreview: () => void;
  onBack: () => void;
  onSave: () => Promise<void>;
  saving: boolean;
  /**
   * A refusal about the whole change, not a field; `failed` is anything unexpected (nothing was saved), and
   * `master_changed` is a refusal of a feature this form does not list: the master changed while it was open.
   */
  failure: PlanErrorCode | 'failed' | 'master_changed' | null;
};

/** The put-on-sale card's view model. */
export type PutOnSaleView = {
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<void>;
  failure: PlanErrorCode | null;
};
