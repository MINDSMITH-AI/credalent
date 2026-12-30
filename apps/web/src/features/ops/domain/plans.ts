// Plans and pricing, and the "Create a plan" form (AIV-P5-027), also used to edit a draft (AIV-P5-077). Pure: no React, no I/O (ADR-003).
import {
  checkPlan,
  CURRENCY,
  MIN_REASON_LENGTH,
  OVERAGE_FEATURES,
  PLAN_ROW_FEATURES,
  PLAN_AUDIENCES,
  PLAN_ELIGIBILITY,
  PLAN_PERIODS,
  PLAN_PRICING,
  PLAN_VAT,
  PLAN_VISIBILITY,
  planChanges,
  planProblems,
  TRIAL_DAYS,
  CANDIDATE_PERIODS,
  WORKSPACE_PERIODS,
  type Feature,
  type FeatureValue,
  type Money,
  type Plan,
  type PlanAudience,
  type PlanChange,
  type PlanErrorCode,
  type PlanFields,
  type PlanPeriod,
  type PlanPricing,
} from '@credalent/billing';
import { z } from 'zod';

export {
  CANDIDATE_PERIODS,
  PLAN_ELIGIBILITY,
  PLAN_PRICING,
  PLAN_VAT,
  planChanges,
  PLAN_VISIBILITY,
  TRIAL_DAYS,
  WORKSPACE_PERIODS,
};
export type {
  Feature,
  FeatureValue,
  Plan,
  PlanAudience,
  PlanChange,
  PlanErrorCode,
  PlanFields,
  PlanPeriod,
  PlanPricing,
};

const money = z
  .object({ amountMinor: z.number().int().min(0).max(100_000_000), currency: z.literal(CURRENCY) })
  .strict();
const day = z.iso.date();
const planLimit = z.union([z.number().int(), z.literal('unlimited')]).nullable();
// Strict, and a number is any number: whether it fits the feature's type is the shared rule's to say, with the feature's key.
const featureValue = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('number'), value: z.number(), overage: money.optional() }).strict(),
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
    pricing: z.enum(PLAN_PRICING),
    price: money.nullable(),
    yearlyPrice: money.nullable(),
    period: z.enum(PLAN_PERIODS).nullable(),
    vat: z.enum(PLAN_VAT),
    trialDays: z.number().int().nullable(),
    membersIncluded: planLimit,
    liveJobs: planLimit,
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

/** The request of "Make default" and "Remove default" (AIV-P5-042): the reason's length is the use case's rule. */
export const defaultPlanSchema = z
  .object({ planId: z.uuid(), isDefault: z.boolean(), reason: z.string().trim().max(500) })
  .strict();
export type DefaultPlanRequest = z.input<typeof defaultPlanSchema>;

/** The request of "Save changes" on a draft: the plan, the version the form was opened on, the fields and the reason. */
export const editPlanSchema = z
  .object({
    planId: z.uuid(),
    expectedUpdatedAt: z.iso.datetime(),
    fields: createPlanSchema,
    reason: z.string().trim().max(500),
  })
  .strict();
export type EditPlanRequest = z.input<typeof editPlanSchema>;

/** What the server actions answer: an expected refusal is a code, never a thrown message. */
export type CreatePlanResult = { ok: true; id: string } | { ok: false; error: PlanErrorCode; featureKey?: string };
export type EditPlanResult = { ok: true } | { ok: false; error: PlanErrorCode; featureKey?: string };
export type PutOnSaleResult = { ok: true } | { ok: false; error: PlanErrorCode };
export type DefaultPlanResult = PutOnSaleResult;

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
  pricing: PlanPricing;
  price: string;
  yearlyPrice: string;
  period: PlanPeriod;
  vat: (typeof PLAN_VAT)[number];
  trial: string;
  /** A count as typed, or `unlimited` (the Unlimited box), as `liveJobs`. */
  members: string;
  liveJobs: string;
  extraMember: string;
  eligibility: (typeof PLAN_ELIGIBILITY)[number];
  /** Months, or `none`. */
  endsAfter: string;
  onSaleFrom: string;
  visibility: (typeof PLAN_VISIBILITY)[number];
  /** Why a draft is being changed; not used by a new plan. */
  reason: string;
  /** By feature key: a number's text for a limit or a quota, `off`, `on` or `addon` for a switch. */
  features: Record<string, string>;
  /** An add-on's price in AED, by feature key, as typed. */
  addonPrices: Record<string, string>;
  /** The price in AED of one unit above a monthly quota, as typed, by feature key; no entry: overage is not sold. */
  overagePrices: Record<string, string>;
};

/** Whether a plan may sell this feature's use above its monthly quota (AIV-P5-081): evidence checks only. */
export const sellsOverage = (feature: Pick<Feature, 'key' | 'type'>) =>
  feature.type === 'monthly_quota' && (OVERAGE_FEATURES as readonly string[]).includes(feature.key);

/** The features a plan sets one by one: the master's, but Members and Live jobs, which are the plan's own fields. */
export const planFeaturesOf = (master: readonly Feature[]) =>
  master.filter((feature) => !(PLAN_ROW_FEATURES as readonly string[]).includes(feature.key));
const isNumeric = (feature: Feature) => feature.type === 'limit' || feature.type === 'monthly_quota';

export const emptyForm = (audience: PlanAudience, master: readonly Feature[]): PlanFormValues => ({
  audience,
  name: '',
  description: '',
  pricing: 'list',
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
  reason: '',
  features: Object.fromEntries(planFeaturesOf(master).map((feature) => [feature.key, isNumeric(feature) ? '' : 'off'])),
  addonPrices: {},
  overagePrices: {},
});

// Whole fils to the text a person types ("750", "29.50"); `parseAed` reads it back exactly.
const aedText = (value: Money | null) =>
  value ? (value.amountMinor / 100).toFixed(value.amountMinor % 100 ? 2 : 0) : '';

/** A saved draft as the form's text fields (AIV-P5-077). A feature it never set starts Off, or empty for a number. */
export function formValuesOf(plan: Plan, master: readonly Feature[]): PlanFormValues {
  const empty = emptyForm(plan.audience, master);
  const values = Object.entries(plan.features);
  return {
    ...empty,
    name: plan.name,
    description: plan.description,
    pricing: plan.pricing,
    price: aedText(plan.price),
    yearlyPrice: aedText(plan.yearlyPrice),
    period: plan.period ?? empty.period,
    vat: plan.vat,
    trial: String(plan.trialDays ?? 0),
    members: String(plan.membersIncluded ?? ''),
    liveJobs: String(plan.liveJobs ?? ''),
    extraMember: aedText(plan.extraMember),
    eligibility: plan.eligibility ?? empty.eligibility,
    endsAfter: String(plan.endsAfterMonths ?? 'none'),
    onSaleFrom: plan.onSaleFrom ?? '',
    visibility: plan.visibility,
    features: {
      ...empty.features,
      ...Object.fromEntries(values.map(([key, v]) => [key, v.kind === 'number' ? String(v.value) : v.kind])),
    },
    addonPrices: Object.fromEntries(
      values.flatMap(([key, v]) => (v.kind === 'addon' ? [[key, aedText(v.price)]] : [])),
    ),
    overagePrices: Object.fromEntries(
      values.flatMap(([key, v]) => (v.kind === 'number' && v.overage ? [[key, aedText(v.overage)]] : [])),
    ),
  };
}

export type FormField = Exclude<keyof PlanFormValues, 'features' | 'addonPrices' | 'overagePrices'>;
/** A refusal beside its field, or beside a feature (by key) of the feature list. */
export type FormErrors = Partial<Record<FormField, PlanErrorCode>> & { features?: Record<string, PlanErrorCode> };

// A typed value that is not a number goes on as NaN, which the shared rules refuse with the field's own code.
const aed = (text: string): Money => ({ amountMinor: parseAed(text) ?? Number.NaN, currency: CURRENCY });
const optionalAed = (text: string) => (text.trim() ? aed(text) : null);
const count = (text: string) =>
  text === 'unlimited'
    ? ('unlimited' as const)
    : text.trim() === ''
      ? null
      : /^\d{1,5}$/.test(text.trim())
        ? Number(text)
        : Number.NaN;
// A limit or quota as typed: a whole number, with a minus sign allowed so the rule can say "Enter 0 or more".
const limit = (text: string) => (/^-?\d{1,9}$/.test(text.trim()) ? Number(text) : Number.NaN);

function featureValueOf(feature: Feature, v: PlanFormValues): FeatureValue {
  const text = v.features[feature.key] ?? '';
  if (isNumeric(feature)) {
    const price = v.overagePrices[feature.key];
    return { kind: 'number', value: limit(text), ...(price !== undefined && { overage: aed(price) }) };
  }
  if (text === 'addon') return { kind: 'addon', price: aed(v.addonPrices[feature.key] ?? '') };
  return { kind: text === 'on' ? 'on' : 'off' };
}

const FIELD_OF: Record<string, FormField> = {
  name_required: 'name',
  name_unprintable: 'name',
  description_required: 'description',
  description_contact: 'description',
  audience_invalid: 'audience',
  pricing_invalid: 'pricing',
  reason_required: 'reason',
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
  // A candidate plan always has a list price.
  const pricing = workspace ? v.pricing : 'list';
  const list = pricing === 'list';
  const period = list ? v.period : pricing === 'by_agreement' ? 'yearly' : null;
  return {
    audience: v.audience,
    name: v.name,
    description: v.description,
    pricing,
    price: list ? aed(v.price) : null,
    yearlyPrice: period === 'monthly_and_yearly' ? aed(v.yearlyPrice) : null,
    period,
    vat: v.vat,
    trialDays: workspace ? (pricing === 'by_agreement' ? 0 : Number(v.trial)) : null,
    membersIncluded: workspace ? count(v.members) : null,
    liveJobs: workspace ? count(v.liveJobs) : null,
    extraMember: workspace && list && v.members !== 'unlimited' ? optionalAed(v.extraMember) : null,
    eligibility: workspace ? null : v.eligibility,
    endsAfterMonths: workspace || v.endsAfter === 'none' ? null : Number(v.endsAfter),
    onSaleFrom: workspace || !v.onSaleFrom.trim() ? null : v.onSaleFrom.trim(),
    visibility: v.visibility,
    features: workspace
      ? Object.fromEntries(planFeaturesOf(master).map((feature) => [feature.key, featureValueOf(feature, v)]))
      : {},
  };
}

/**
 * The same rules the server applies (`checkPlan`), so the form and the server never disagree. Returns the checked fields,
 * or every refusal, each beside its field or feature: the first where one has two.
 */
export function checkForm(
  v: PlanFormValues,
  master: readonly Feature[],
): { fields: PlanFields } | { errors: FormErrors } {
  const fields = fieldsOf(v, master);
  const problems = planProblems(fields, master);
  if (problems.length === 0) return { fields: checkPlan(fields, master) };
  const errors: FormErrors = {};
  for (const { code, featureKey } of problems) {
    const field = fieldOf(code);
    if (featureKey) (errors.features ??= {})[featureKey] ??= code;
    else if (field) errors[field] ??= code;
  }
  return { errors };
}

/** How a plan reads to a person: the price as its amount and the rest, and what it includes. Built by `usePlanText`. */
export type PlanText = {
  /** `card` is the pricing card's one sentence for a plan with no list price. */
  price(plan: PlanFields): { amount: string; rest: string; card?: string };
  includes(plan: PlanFields): string;
  /** One line of an edit's preview: "Live jobs: 5 → 8". */
  change(change: PlanChange, features: readonly Feature[]): string;
};

/** What a plan says about one feature, for the comparison table. */
export type FeatureCell =
  /** `overage`: the price of one above the quota; null: new ones wait there; absent: the feature never sells any. */
  | { kind: 'number'; value: number; overage?: Money | null }
  | { kind: 'any' | 'unlimited' | 'included' | 'not_included' | 'addon' | 'not_set' };

const [MEMBERS, LIVE_JOBS] = PLAN_ROW_FEATURES;

/** Members and Live jobs read the plan's own fields (stored once); every other feature reads what the plan stored. */
export function featureCell(plan: Plan, feature: Feature): FeatureCell {
  const own = feature.key === MEMBERS ? plan.membersIncluded : feature.key === LIVE_JOBS ? plan.liveJobs : undefined;
  // The artboard's words: members "Any", live jobs "Unlimited".
  if (own === 'unlimited') return { kind: feature.key === MEMBERS ? 'any' : 'unlimited' };
  if (own !== undefined) return own === null ? { kind: 'not_set' } : { kind: 'number', value: own };
  const value = plan.features[feature.key];
  if (!value) return { kind: 'not_set' };
  if (value.kind === 'number')
    return { kind: 'number', value: value.value, ...(sellsOverage(feature) && { overage: value.overage ?? null }) };
  return { kind: value.kind === 'on' ? 'included' : value.kind === 'off' ? 'not_included' : 'addon' };
}

/** How many features a plan includes outright: switched on, or a limit or quota above 0. Add-ons are sold apart. */
export const includedFeatureCount = (plan: Pick<PlanFields, 'features'>) =>
  Object.values(plan.features).filter((v) => v.kind === 'on' || (v.kind === 'number' && v.value > 0)).length;

/** The create and edit form's view model. */
export type PlanFormView = {
  text: PlanText;
  /** The form, for going to its first invalid field. */
  formRef: { current: HTMLFormElement | null };
  /** The draft being edited, by the name it is saved under; null for a new plan. */
  editing: { name: string } | null;
  /** The preview's changed fields when editing; empty when nothing changed, and then it cannot be saved. */
  changes: string[] | null;
  values: PlanFormValues;
  onChange: (field: FormField, value: string) => void;
  /** The features the form sets one by one (the master's, but Members and Live jobs), in the master's order. */
  features: Feature[];
  onFeatureChange: (key: string, value: string) => void;
  onAddonPriceChange: (key: string, value: string) => void;
  /** `null` turns overage off for the feature; a text is its price as typed. */
  onOverageChange: (key: string, price: string | null) => void;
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

/** The default-mark card's view model: `current` is the plan marked today, null when none is. */
export type DefaultPlanView = PutOnSaleView & { isDefault: boolean; current: string | null };

/** Delete or restore a plan (AIV-P2-240). */
export const planRemovalSchema = z.object({ planId: z.uuid(), reason: z.string().max(500) });
export type PlanRemovalRequest = z.input<typeof planRemovalSchema>;
