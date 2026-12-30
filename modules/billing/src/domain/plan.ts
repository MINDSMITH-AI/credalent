// Plans (AIV-P5-027): what workspaces and candidates can buy. Platform data an operator drafts and puts on sale; assessment
// and ranking never read it (AGENTS.md 1.8). Money is integer minor units plus the ISO currency (AGENTS.md 3.8).
import { PRINTABLE, printed } from './billingDetails.ts';
import type { Feature } from './feature.ts';

export const PLAN_AUDIENCES = ['workspace', 'candidate'] as const;
export type PlanAudience = (typeof PLAN_AUDIENCES)[number];

/** AED only (owner, 11 Dec 2026, #1387): one currency, so a plan never mixes two. */
export const CURRENCY = 'AED';
export type Money = { amountMinor: number; currency: typeof CURRENCY };

export const WORKSPACE_PERIODS = ['monthly', 'yearly', 'monthly_and_yearly'] as const;
export const CANDIDATE_PERIODS = ['monthly', 'yearly', 'three_months_once'] as const;
export const PLAN_PERIODS = ['monthly', 'yearly', 'monthly_and_yearly', 'three_months_once'] as const;
export type PlanPeriod = (typeof PLAN_PERIODS)[number];

export const PLAN_VAT = ['included', 'excluded'] as const;
export const PLAN_VISIBILITY = ['public', 'private'] as const;
export const PLAN_ELIGIBILITY = ['verified_university_email', 'anyone', 'invitation_only'] as const;
export const PLAN_STATUSES = ['draft', 'on_sale'] as const;
export const TRIAL_DAYS = [0, 7, 14] as const;
/** How a plan is priced (AIV-P5-076). Only a list price has an amount: the others have none, never a 0 that means free. */
export const PLAN_PRICING = ['list', 'free_trial', 'by_agreement'] as const;
export type PlanPricing = (typeof PLAN_PRICING)[number];

/** A plan's limit: a whole number, or no limit at all. */
export type Limit = number | 'unlimited';

/**
 * Whether one more fits under a limit the plan holds. A caller checks for absence first: a feature with no `plan_feature`
 * row has no limit applied (owner, 23 Dec 2026, ADR-023 point 10), which is neither an error nor a reached quota, so
 * never pass undefined or null here. It throws only for a held value that is corrupt, never reading it as unlimited.
 */
export function withinLimit(limit: Limit, count: number): boolean {
  if (limit === 'unlimited') return true;
  if (!Number.isInteger(limit) || limit < 0) throw new TypeError('no limit value');
  return count < limit;
}

// An upper bound a typo cannot pass: AED 1,000,000 in fils. Not a price rule.
const MAX_MINOR = 100_000_000;

type PlanField =
  | 'audience'
  | 'pricing'
  | 'price'
  | 'yearlyPrice'
  | 'period'
  | 'vat'
  | 'trial'
  | 'members'
  | 'liveJobs'
  | 'extraMember'
  | 'eligibility'
  | 'endsAfter'
  | 'onSaleFrom'
  | 'visibility';
/** A refusal of one feature's value (AIV-P5-040): the error carries the feature's key. */
type PlanFeatureErrorCode =
  | 'feature_unknown'
  | 'feature_missing'
  | 'feature_not_a_number'
  | 'feature_negative'
  | 'feature_too_large'
  | 'feature_choice'
  | 'feature_choice_addon'
  | 'feature_addon_price'
  | 'feature_overage_not_sold'
  | 'feature_overage_price';
export type PlanErrorCode =
  | 'name_required'
  | 'name_unprintable'
  | 'description_required'
  | 'description_contact'
  | `${PlanField}_invalid`
  | PlanFeatureErrorCode
  | 'reason_required'
  | 'not_found'
  | 'not_a_draft'
  | 'default_not_allowed'
  | 'currency_invalid'
  | 'changed'
  | 'unchanged'
  | 'is_default'
  | 'not_deleted'
  | 'was_on_sale';

export class PlanError extends Error {
  readonly code: PlanErrorCode;
  /** The feature a `feature_*` refusal is about; undefined for every other code. */
  readonly featureKey: string | undefined;
  constructor(code: PlanErrorCode, featureKey?: string) {
    super(code);
    this.name = 'PlanError';
    this.code = code;
    this.featureKey = featureKey;
  }
}

// A feature's limit or quota on a plan is a whole number, 0 to 1,000,000. shortcut: no "unlimited" for a feature of the
// master (only the plan row's Members and Live jobs have it); give it the same `Limit` with AIV-P5-040's follow-up (#1354).
const MAX_LIMIT = 1_000_000;

/**
 * What a plan says about one feature of the master, by the master's type: a number for a limit or a monthly quota, off or
 * on for a switch, and an add-on with its price where it can be sold separately. `overage` is what one unit above a
 * monthly quota costs where the plan sells it (AIV-P5-081, ADR-023 point 5); absent, work waits at the quota.
 */
export type FeatureValue =
  | { kind: 'number'; value: number; overage?: Money | undefined }
  | { kind: 'off' }
  | { kind: 'on' }
  | { kind: 'addon'; price: Money };

/** The monthly quotas a plan may sell overage for. `intake.cvs` sells none (AIV-P2-177). */
export const OVERAGE_FEATURES = ['evidence.checks'] as const;

/** By feature key. Never `core.members` and `core.jobs`: those are the plan's own Members and Live jobs, stored once. */
export type PlanFeatures = Record<string, FeatureValue>;

/** The two features whose value is the plan row's own `membersIncluded` and `liveJobs` (one stored value, not two). */
export const PLAN_ROW_FEATURES = ['core.members', 'core.jobs'] as const;

/** What an operator writes. The fields of the other audience are null. */
export type PlanFields = {
  audience: PlanAudience;
  name: string;
  description: string;
  /** `free_trial` and `by_agreement` are for workspace plans only and have no price. */
  pricing: PlanPricing;
  price: Money | null;
  /** Only with the period `monthly_and_yearly`: the artboard's list draws both prices. */
  yearlyPrice: Money | null;
  /** Null for a free trial: nothing is billed. Always `yearly` by agreement. */
  period: PlanPeriod | null;
  vat: (typeof PLAN_VAT)[number];
  /** Workspace plans only. */
  trialDays: number | null;
  membersIncluded: Limit | null;
  liveJobs: Limit | null;
  extraMember: Money | null;
  /** Candidate plans only. */
  eligibility: (typeof PLAN_ELIGIBILITY)[number] | null;
  endsAfterMonths: number | null;
  /** A date, `YYYY-MM-DD`. */
  onSaleFrom: string | null;
  visibility: (typeof PLAN_VISIBILITY)[number];
  /** Workspace plans: a value for every feature of the master except `PLAN_ROW_FEATURES`. Candidate plans: empty. */
  features: PlanFeatures;
};

export type Plan = PlanFields & {
  id: string;
  status: (typeof PLAN_STATUSES)[number];
  /** The one workspace plan on sale that a workspace with no running subscription reads (AIV-P5-042). */
  isDefault: boolean;
  /** ISO time of the last change: an edit names the version it was made on (AIV-P5-077). */
  updatedAt: string;
  /** Soft delete (AIV-P2-240): who, when and why; absent or null while the plan is offered. */
  deleted?: Deletion | null;
  /** Once on sale a plan's content never changes again, also after it is deleted and restored as a draft. */
  everOnSale?: boolean;
};
/** `at` is an ISO time, `by` the operator's opaque id. */
export type Deletion = { at: string; by: string; reason: string };

// The platform audit log refuses an email address or a phone number in any value, and an edit records the description.
// Must match `looksPersonal` in modules/audit/src/domain/entry.ts (not exported): a number inside a sentence passes both.
const holdsContact = (text: string) => text.includes('@') || /^\+?\d{7,15}$/.test(text.replace(/[\s().-]/g, ''));

const isMoney = (m: Money | null, max = MAX_MINOR): m is Money =>
  m !== null &&
  m.currency === CURRENCY &&
  Number.isInteger(m.amountMinor) &&
  m.amountMinor >= 0 &&
  m.amountMinor <= max;
const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 10_000;
const isPlanLimit = (n: Limit | null) => n === 'unlimited' || isCount(n);
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

const isWhole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/** The refusals of the features against the master's types, with each feature's key: at most one a feature. */
function featureProblems(features: PlanFeatures, master: readonly Feature[]): PlanError[] {
  const problems: PlanError[] = [];
  const byKey = new Map(master.map((feature) => [feature.key, feature]));
  for (const key of Object.keys(features)) {
    if (!byKey.has(key) || (PLAN_ROW_FEATURES as readonly string[]).includes(key))
      problems.push(new PlanError('feature_unknown', key));
  }
  const check = (feature: Feature) => {
    const value = features[feature.key];
    if (!value) throw new PlanError('feature_missing', feature.key);
    const key = feature.key;
    if (feature.type === 'limit' || feature.type === 'monthly_quota') {
      if (value.kind !== 'number' || !isWhole(value.value)) throw new PlanError('feature_not_a_number', key);
      if (value.value < 0) throw new PlanError('feature_negative', key);
      if (value.value > MAX_LIMIT) throw new PlanError('feature_too_large', key);
      if (value.overage !== undefined) {
        if (feature.type !== 'monthly_quota' || !(OVERAGE_FEATURES as readonly string[]).includes(key))
          throw new PlanError('feature_overage_not_sold', key);
        // A price of 0 is not a sale: the operator means not sold.
        if (!isMoney(value.overage) || value.overage.amountMinor <= 0)
          throw new PlanError('feature_overage_price', key);
      }
    } else if (value.kind === 'number')
      throw new PlanError(feature.type === 'on_off' ? 'feature_choice' : 'feature_choice_addon', key);
    else if (value.kind === 'addon') {
      // An add-on is only for a feature that can be sold separately; a plain switch is Off or On.
      if (feature.type === 'on_off') throw new PlanError('feature_choice', key);
      // A price of 0 is not an add-on: the operator means On.
      if (!isMoney(value.price) || value.price.amountMinor <= 0) throw new PlanError('feature_addon_price', key);
    }
  };
  for (const feature of master) {
    if ((PLAN_ROW_FEATURES as readonly string[]).includes(feature.key)) continue;
    try {
      check(feature);
    } catch (error) {
      if (!(error instanceof PlanError)) throw error;
      problems.push(error);
    }
  }
  return problems;
}

/** The text fields as stored: the name as printed, the description trimmed. */
const tidied = (f: PlanFields) => ({ name: printed(f.name), description: f.description.trim() });

/**
 * Every refusal of the fields against the feature master, in the order of the fields below, so a form can show them all.
 */
export function planProblems(f: PlanFields, master: readonly Feature[]): PlanError[] {
  const { name, description } = tidied(f);
  const problems: PlanError[] = [];
  const add = (code: PlanErrorCode) => void problems.push(new PlanError(code));
  if (!name) add('name_required');
  // An invoice prints a workspace plan's name (ADR-032).
  else if (f.audience === 'workspace' && !PRINTABLE.test(name)) add('name_unprintable');
  if (!description) add('description_required');
  else if (holdsContact(description)) add('description_contact');
  const fail = (field: PlanField) => add(`${field}_invalid`);
  if (!PLAN_AUDIENCES.includes(f.audience)) fail('audience');
  const workspace = f.audience === 'workspace';
  if (!PLAN_PRICING.includes(f.pricing) || (!workspace && f.pricing !== 'list')) fail('pricing');
  if (f.pricing === 'list' ? !isMoney(f.price) : f.price !== null) fail('price');
  if (f.pricing === 'free_trial') {
    if (f.period !== null) fail('period');
  } else if (f.pricing === 'by_agreement') {
    if (f.period !== 'yearly') fail('period');
  } else if (!(workspace ? WORKSPACE_PERIODS : CANDIDATE_PERIODS).includes(f.period as never)) fail('period');
  if (f.period === 'monthly_and_yearly' ? !isMoney(f.yearlyPrice) : f.yearlyPrice !== null) fail('yearlyPrice');
  if (!PLAN_VAT.includes(f.vat) || (!workspace && f.vat !== 'included')) fail('vat');
  if (!PLAN_VISIBILITY.includes(f.visibility)) fail('visibility');
  if (workspace) {
    // A free plan is itself the trial, so it has a length; a plan by agreement offers none.
    if (
      !TRIAL_DAYS.includes(f.trialDays as never) ||
      (f.pricing === 'free_trial' && f.trialDays === 0) ||
      (f.pricing === 'by_agreement' && f.trialDays !== 0)
    )
      fail('trial');
    if (!isPlanLimit(f.membersIncluded)) fail('members');
    if (!isPlanLimit(f.liveJobs)) fail('liveJobs');
    // An extra member is bought beyond a limit: no price list, or no limit, means none.
    if (
      f.extraMember !== null &&
      (!isMoney(f.extraMember) || f.pricing !== 'list' || f.membersIncluded === 'unlimited')
    )
      fail('extraMember');
    if (f.eligibility !== null) fail('eligibility');
    if (f.endsAfterMonths !== null) fail('endsAfter');
    if (f.onSaleFrom !== null) fail('onSaleFrom');
  } else {
    if (f.trialDays !== null) fail('trial');
    if (f.membersIncluded !== null) fail('members');
    if (f.liveJobs !== null) fail('liveJobs');
    if (f.extraMember !== null) fail('extraMember');
    if (f.eligibility === null || !PLAN_ELIGIBILITY.includes(f.eligibility)) fail('eligibility');
    if (
      f.endsAfterMonths !== null &&
      !(Number.isInteger(f.endsAfterMonths) && f.endsAfterMonths >= 1 && f.endsAfterMonths <= 60)
    )
      fail('endsAfter');
    if (f.onSaleFrom !== null && !isDay(f.onSaleFrom)) fail('onSaleFrom');
  }
  if (workspace) problems.push(...featureProblems(f.features, master));
  else if (Object.keys(f.features).length > 0)
    problems.push(new PlanError('feature_unknown', Object.keys(f.features)[0]));
  return problems;
}

/**
 * Trims and checks the fields against the feature master; throws `PlanError`, the first of `planProblems`. Nothing is
 * patched up: a field the audience does not have must be null, and a candidate plan has no features.
 */
export function checkPlan(f: PlanFields, master: readonly Feature[]): PlanFields {
  const [problem] = planProblems(f, master);
  if (problem) throw problem;
  return { ...f, ...tidied(f) };
}

/** A description saved before `checkPlan` refused contact details: an edit must not repeat it in the audit log. */
export const auditableDescription = (text: string) => (holdsContact(text) ? null : text);

export const valueText = (v: FeatureValue) =>
  v.kind === 'number'
    ? v.overage
      ? `${v.value} overage ${v.overage.amountMinor} ${v.overage.currency}`
      : String(v.value)
    : v.kind === 'addon'
      ? `addon ${v.price.amountMinor} ${v.price.currency}`
      : v.kind;

const CHANGE_FIELDS = [
  'name',
  'description',
  'pricing',
  'price',
  'yearlyPrice',
  'period',
  'vat',
  'trialDays',
  'membersIncluded',
  'liveJobs',
  'extraMember',
  'eligibility',
  'endsAfterMonths',
  'onSaleFrom',
  'visibility',
] as const;

/** One difference between two versions of a plan: a field, or one feature's value (`key`). */
export type PlanChange =
  | {
      [F in (typeof CHANGE_FIELDS)[number]]: { field: F; before: PlanFields[F]; after: PlanFields[F] };
    }[(typeof CHANGE_FIELDS)[number]]
  | { field: 'features'; key: string; before: FeatureValue | undefined; after: FeatureValue | undefined };

const comparable = (v: unknown) =>
  v !== null && typeof v === 'object' ? String((v as Money).amountMinor) : String(v ?? '');

/** What differs between two plans of one audience (AIV-P5-077), in the form's order. */
export function planChanges(before: PlanFields, after: PlanFields): PlanChange[] {
  const fields = CHANGE_FIELDS.filter((field) => comparable(before[field]) !== comparable(after[field])).map(
    (field) => ({ field, before: before[field], after: after[field] }) as PlanChange,
  );
  const keys = [...new Set([...Object.keys(before.features), ...Object.keys(after.features)])].toSorted();
  const features = keys.flatMap((key): PlanChange[] => {
    const was = before.features[key];
    const is = after.features[key];
    return (was && valueText(was)) === (is && valueText(is))
      ? []
      : [{ field: 'features', key, before: was, after: is }];
  });
  return [...fields, ...features];
}
