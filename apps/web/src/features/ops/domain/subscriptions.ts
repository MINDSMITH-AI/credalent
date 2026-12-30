// "Create a subscription" (AIV-P5-028). Pure: no React, no I/O (ADR-003).
import {
  checkComplimentary,
  INVOICE_DUE_DAYS,
  PAYMENT_METHODS,
  PLAN_ROW_FEATURES,
  SUBSCRIPTION_PERIODS,
  SubscriptionError,
  type ComplimentaryFields,
  type Feature,
  type FirstInvoice,
  type Override,
  type Plan,
  type SubscriptionErrorCode,
  type SubscriptionPeriod,
} from '@credalent/billing';
import { z } from 'zod';
import { sellsOverage } from './plans.ts';

export { INVOICE_DUE_DAYS };
export type { ComplimentaryFields, Feature, FirstInvoice, Plan, SubscriptionErrorCode, SubscriptionPeriod };

/**
 * The requests of the server actions, strict: a field they do not know is refused, so no amount can ride along. The
 * server computes every amount from the plan; the request holds the choice only.
 */
export const workspaceRequestSchema = z.strictObject({
  workspaceId: z.uuid(),
  planId: z.uuid(),
  members: z.number(),
  period: z.enum(SUBSCRIPTION_PERIODS),
  startsOn: z.string().max(10),
  payment: z.enum(PAYMENT_METHODS),
  addOns: z.array(z.string().max(100)).max(100),
  overrides: z
    .array(
      z.strictObject({
        featureKey: z.string().max(100),
        value: z.discriminatedUnion('kind', [
          z.strictObject({ kind: z.literal('number'), value: z.number() }),
          z.strictObject({ kind: z.literal('on') }),
          z.strictObject({ kind: z.literal('off') }),
        ]),
        endsOn: z.string().max(10),
      }),
    )
    .max(100),
  reason: z.string().max(500),
});
export type WorkspaceRequest = z.input<typeof workspaceRequestSchema>;

/** "Create subscription": the choice plus the key of this form, so confirming twice creates once. */
export const createWorkspaceRequestSchema = workspaceRequestSchema.extend({ requestKey: z.uuid() });
export type CreateWorkspaceRequest = z.input<typeof createWorkspaceRequestSchema>;

export const complimentaryRequestSchema = z.strictObject({
  accountId: z.string().trim().max(64),
  endsOn: z.string().max(10),
  reason: z.string().max(500),
});
export type ComplimentaryRequest = z.input<typeof complimentaryRequestSchema>;

/** What the actions answer: an expected refusal is a code (and the feature it is about), never a thrown message. */
export type SubscriptionResult<T> =
  { ok: true; value: T } | { ok: false; error: SubscriptionErrorCode; featureKey?: string | undefined };

export type FormField =
  | 'workspace'
  | 'plan'
  | 'members'
  | 'period'
  | 'startsOn'
  | 'payment'
  | 'accountId'
  | 'endsOn'
  | 'reason'
  | 'extras'
  | `override:${string}`;
export type FormErrors = Partial<Record<FormField, SubscriptionErrorCode>>;

const FIELD_OF: Record<SubscriptionErrorCode, FormField | null> = {
  // AIV-P2-240: refusals of a removal, never of this form.
  invoiced: null,
  not_deleted: null,
  no_planned_end: null,
  end_arrived: null,
  workspace_invalid: 'workspace',
  workspace_not_found: 'workspace',
  workspace_has_subscription: 'workspace',
  plan_invalid: 'plan',
  plan_not_found: 'plan',
  plan_not_on_sale: 'plan',
  members_invalid: 'members',
  period_invalid: 'period',
  starts_on_invalid: 'startsOn',
  payment_invalid: 'payment',
  vat_missing: null,
  account_invalid: 'accountId',
  account_not_found: 'accountId',
  already_plus: 'accountId',
  ends_on_required: 'endsOn',
  ends_on_invalid: 'endsOn',
  reason_required: 'reason',
  reason_has_contact: 'reason',
  addon_not_offered: 'extras',
  override_unknown: 'extras',
  override_value_invalid: 'extras',
  override_ends_on_required: 'extras',
  override_ends_on_invalid: 'extras',
  override_conflict: 'extras',
  // A change of plan or seats (AIV-P5-057) is made on the workspace's page, never on this form.
  no_subscription: null,
  already_ended: null,
  seats_in_use: null,
  unchanged: null,
  changed: null,
  // More places (AIV-P2-205) are given on the company's people page.
  places_not_more: null,
  change_pending: null,
};

/** The field a refusal belongs to (an override's own row when it names a feature); null for one about the whole change. */
export const fieldOf = (code: SubscriptionErrorCode, featureKey?: string): FormField | null =>
  featureKey && code.startsWith('override_') ? `override:${featureKey}` : FIELD_OF[code];

export type SubscriptionKind = 'workspace' | 'candidate';

/** The form's values; the numbers and days are typed text until they are checked. */
export type SubscriptionFormValues = {
  kind: SubscriptionKind;
  /** The workspace chosen from the search: its opaque id and its name, which the console may show (ADR-012). */
  workspace: { id: string; name: string } | null;
  planId: string;
  members: string;
  period: SubscriptionPeriod;
  startsOn: string;
  accountId: string;
  endsOn: string;
  reason: string;
  addOns: string[];
  /** By feature key: the value as typed (a number, or `on` or `off`) and its last day. */
  overrides: Record<string, OverrideDraft>;
};
export type OverrideDraft = { value: string; endsOn: string };

/**
 * A feature's value on the plan, as "What they get" shows it. `none`: a switch that is not in the plan. `unset`: a limit
 * or quota the plan holds no value for, so none applies (ADR-023 point 10). `any` (Members) and `unlimited` (Live jobs):
 * the plan row says no limit, in the Plans list's words.
 */
export type PlanGives =
  /** `overage`, for evidence checks only: the plan's price of one above the quota, or null when new ones wait. */
  | { kind: 'limit' | 'quota'; value: number; overage?: { amountMinor: number; currency: 'AED' } | null }
  | { kind: 'addon'; price: { amountMinor: number; currency: 'AED' } }
  | { kind: 'on' }
  | { kind: 'none' }
  | { kind: 'unset' }
  | { kind: 'any' }
  | { kind: 'unlimited' };

/** `numeric`: a limit or quota by the master's type, never by what the plan happens to store. */
export type FeatureRow = { key: string; label: string; numeric: boolean; gives: PlanGives };

/** One row for every feature of the master, with what this plan gives. Members and Live jobs are the plan's own fields. */
export function featureRows(master: readonly Feature[], plan: Plan | undefined): FeatureRow[] {
  if (!plan) return [];
  const [membersKey] = PLAN_ROW_FEATURES;
  return master.map(({ key, label, type }): FeatureRow => {
    const planRow = (PLAN_ROW_FEATURES as readonly string[]).includes(key);
    const numeric = planRow || type === 'limit' || type === 'monthly_quota';
    const value = plan.features[key];
    const amount = planRow
      ? key === membersKey
        ? plan.membersIncluded
        : plan.liveJobs
      : value?.kind === 'number'
        ? value.value
        : null;
    const gives: PlanGives = numeric
      ? amount === null
        ? { kind: 'unset' }
        : amount === 'unlimited'
          ? { kind: key === membersKey ? 'any' : 'unlimited' }
          : {
              kind: type === 'monthly_quota' && !planRow ? 'quota' : 'limit',
              value: amount,
              ...(sellsOverage({ key, type }) && { overage: (value?.kind === 'number' && value.overage) || null }),
            }
      : value?.kind === 'addon'
        ? { kind: 'addon', price: value.price }
        : { kind: value?.kind === 'on' ? 'on' : 'none' };
    return { key, label, numeric, gives };
  });
}

/** What "Agree a change" starts from: the plan's number (empty when it holds none), or the switch turned the other way. */
export const firstDraft = ({ numeric, gives }: FeatureRow): OverrideDraft => ({
  value: numeric ? ('value' in gives ? String(gives.value) : '') : gives.kind === 'on' ? 'off' : 'on',
  endsOn: '',
});

/** Plans an operator can start for a workspace: workspace plans that are on sale (a private plan too: only an operator assigns it). */
export const sellablePlans = (plans: readonly Plan[]) =>
  // A free trial and a plan by agreement have no price to invoice.
  plans.filter((plan) => plan.audience === 'workspace' && plan.status === 'on_sale' && plan.pricing === 'list');

/** The members the form starts with: the plan's included count, or nothing to suggest when it has no limit. */
export const membersOf = (plan: Plan | undefined) =>
  typeof plan?.membersIncluded === 'number' ? String(plan.membersIncluded) : '';

export const emptyForm = (plans: readonly Plan[], today: string): SubscriptionFormValues => {
  const first = sellablePlans(plans)[0];
  return {
    kind: 'workspace',
    workspace: null,
    planId: first?.id ?? '',
    members: membersOf(first),
    period: 'monthly',
    startsOn: today,
    accountId: '',
    endsOn: '',
    reason: '',
    addOns: [],
    overrides: {},
  };
};

/** The periods a plan is sold for. */
export const periodsOf = (plan: Plan | undefined): SubscriptionPeriod[] =>
  !plan
    ? []
    : plan.period === 'monthly_and_yearly'
      ? ['monthly', 'yearly']
      : plan.period === 'yearly'
        ? ['yearly']
        : ['monthly'];

/**
 * The checks a form can make without the server: something chosen and a number typed. Everything that depends on the
 * plan, the VAT rule or the clock is the server's and comes back with the preview.
 */
export function checkWorkspaceForm(v: SubscriptionFormValues): { request: WorkspaceRequest } | { errors: FormErrors } {
  if (!v.workspace) return { errors: { workspace: 'workspace_invalid' } };
  if (!v.planId) return { errors: { plan: 'plan_invalid' } };
  const members = /^\d{1,5}$/.test(v.members.trim()) ? Number(v.members) : Number.NaN;
  if (!Number.isInteger(members) || members < 1) return { errors: { members: 'members_invalid' } };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.startsOn)) return { errors: { startsOn: 'starts_on_invalid' } };
  const overrides: Override[] = [];
  for (const [featureKey, { value, endsOn }] of Object.entries(v.overrides)) {
    const field = `override:${featureKey}` as const;
    const typed = value.trim();
    if (!/^(on|off|\d{1,7})$/.test(typed)) return { errors: { [field]: 'override_value_invalid' } };
    if (!endsOn) return { errors: { [field]: 'override_ends_on_required' } };
    overrides.push({
      featureKey,
      value: typed === 'on' || typed === 'off' ? { kind: typed } : { kind: 'number', value: Number(typed) },
      endsOn,
    });
  }
  if (!v.reason.trim()) return { errors: { reason: 'reason_required' } };
  return {
    request: {
      workspaceId: v.workspace.id,
      planId: v.planId,
      members,
      period: v.period,
      startsOn: v.startsOn,
      payment: 'invoice',
      addOns: v.addOns,
      overrides,
      reason: v.reason,
    },
  };
}

// Values `checkComplimentary` accepts, standing in for the other fields while one is checked.
const ACCEPTED = { accountId: '00000000-0000-0000-0000-000000000000', endsOn: '9999-12-31', reason: 'x'.repeat(10) };

/**
 * The same rules the server applies to a complimentary Plus (`checkComplimentary`), so the form and the server agree.
 * It stops at the first problem, so each field is asked alone and every problem shows at once (AIV-P5-028).
 */
export function checkCandidateForm(
  v: SubscriptionFormValues,
  today: string,
): { request: ComplimentaryRequest } | { errors: FormErrors } {
  const typed = { accountId: v.accountId.trim(), endsOn: v.endsOn, reason: v.reason };
  const errors: FormErrors = {};
  for (const name of ['accountId', 'endsOn', 'reason'] as const) {
    try {
      checkComplimentary({ ...ACCEPTED, [name]: typed[name] }, today);
    } catch (error) {
      if (!(error instanceof SubscriptionError)) throw error;
      const field = fieldOf(error.code);
      if (field) errors[field] = error.code;
    }
  }
  return Object.keys(errors).length > 0 ? { errors } : { request: checkComplimentary(typed, today) };
}

/** The last characters of an opaque id: how a candidate account is named on screen, never by name or email. */
export const idEnding = (id: string) => id.slice(-4);

/** The create form's view model. */
export type SubscriptionFormView = {
  /** A refused preview or create focuses its first invalid field. */
  formRef: { current: HTMLFormElement | null };
  values: SubscriptionFormValues;
  plans: Plan[];
  onChange: <K extends keyof SubscriptionFormValues>(field: K, value: SubscriptionFormValues[K]) => void;
  onKindChange: (kind: SubscriptionKind) => void;
  onPlanChange: (planId: string) => void;
  errors: FormErrors;
  /** "What they get": the chosen plan's features, and what this customer takes on top. */
  rows: FeatureRow[];
  onToggleAddOn: (key: string) => void;
  /** Null takes the agreed change away. */
  onOverride: (key: string, draft: OverrideDraft | null) => void;
  /** The workspace search: the typed name, its answer, and the choice. */
  search: {
    query: string;
    onQueryChange: (query: string) => void;
    onSearch: () => void;
    searching: boolean;
    results: { id: string; name: string }[] | null;
    onPick: (workspace: { id: string; name: string }) => void;
    failed: boolean;
  };
  step: 'edit' | 'preview' | 'created';
  /** The first invoice the server computed for the preview; null for a candidate (nothing is charged). */
  invoice: FirstInvoice | null;
  onPreview: () => Promise<void>;
  previewing: boolean;
  onBack: () => void;
  /** Rejects when the call fails (the banner says nothing was created); resolves `false` for a refusal the form shows itself. */
  onCreate: () => Promise<false | undefined>;
  /** A refusal about the whole change (no VAT rule), or `failed` when the preview call did not go through. */
  failure: SubscriptionErrorCode | 'failed' | null;
};
