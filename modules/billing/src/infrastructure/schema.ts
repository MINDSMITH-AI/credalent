import { accountOutboxTable, inboxTable } from '@credalent/db/outbox';
import { candidateAccountPolicy, tenantPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  uniqueIndex,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { IssuedAs } from '../domain/billingDetails.ts';
import { FEATURE_GROUPS, FEATURE_TYPES, type FeatureGroup, type FeatureType } from '../domain/feature.ts';
import { MAX_RATE_BP, VAT_TREATMENTS, type VatTreatmentKind } from '../domain/vat.ts';
import {
  CURRENCY,
  OVERAGE_FEATURES,
  PLAN_AUDIENCES,
  PLAN_ELIGIBILITY,
  PLAN_PERIODS,
  PLAN_PRICING,
  PLAN_ROW_FEATURES,
  PLAN_STATUSES,
  PLAN_VAT,
  PLAN_VISIBILITY,
  TRIAL_DAYS,
  type FeatureValue,
  type Plan,
} from '../domain/plan.ts';
import {
  INVOICE_KINDS,
  INVOICE_STATUSES,
  LINE_KINDS,
  type InvoiceKind,
  type InvoiceStatus,
  type InvoiceTerms,
  type LineKind,
} from '../domain/invoice.ts';
import { LEAVE_REASONS, type LeaveReason } from '../domain/sales.ts';
import { SUBSCRIPTION_STATUSES, type SubscriptionStatus } from '../domain/subscription.ts';
import type { OverrideValue } from '../domain/subscriptionExtras.ts';
import {
  MAX_MEMBERS,
  PAYMENT_METHODS,
  SUBSCRIPTION_PERIODS,
  VAT_COUNTRY,
  type PaymentMethod,
  type SubscriptionPeriod,
} from '../domain/workspaceSubscription.ts';

export const billing = pgSchema('billing');

// Drizzle has no bytea column; the driver reads and writes a Buffer.
const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (bytes) => Buffer.from(bytes),
});

export const inbox = inboxTable(billing);

// No workspace_id: a subscription belongs to the candidate's account, not to a workspace (ADR-009).
export const subscription = billing
  .table(
    'subscription',
    {
      // The candidate account id (the identity user's id): one subscription per account.
      candidateAccountId: uuid('candidate_account_id').primaryKey(),
      plan: text('plan').$type<'free' | 'plus'>().notNull(),
      status: text('status').$type<SubscriptionStatus>().notNull(),
      currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
      stripeCustomerId: text('stripe_customer_id'),
      stripeSubscriptionId: text('stripe_subscription_id'),
      // The payment page that is open (AIV-P4-004): our id, which Stripe carries back, and Stripe's session id.
      checkoutId: uuid('checkout_id'),
      checkoutSessionId: text('checkout_session_id'),
      // Their row in `plus_member`, made with the payment page and dropped when Stripe ends the subscription, at the latest
      // when the account goes. No stored link is left then, though its days may still match this row's (ADR-031 point 9).
      plusMemberId: uuid('plus_member_id'),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      check('subscription_plan_check', sql`${t.plan} in ('free', 'plus')`),
      check(
        'subscription_status_check',
        sql`${t.status} in (${sql.join(
          SUBSCRIPTION_STATUSES.map((s) => sql.raw(`'${s}'`)),
          sql`, `,
        )})`,
      ),
      candidateAccountPolicy('subscription_owner_isolation', t.candidateAccountId),
    ],
  )
  .enableRLS();

// Every Stripe event applied (AIV-P4-005), written in the transaction of the change it made: the primary key is what
// makes a replay, or two deliveries at once, apply once. The event's id and nothing else of it.
export const stripeEvent = billing
  .table(
    'stripe_events',
    {
      id: text('id').primaryKey(),
      candidateAccountId: uuid('candidate_account_id').notNull(),
      receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
    },
    (t) => [candidateAccountPolicy('stripe_events_owner_isolation', t.candidateAccountId)],
  )
  .enableRLS();

// PlanChanged.v1 (AIV-P4-005), written in the candidate account's transaction.
export const outbox = accountOutboxTable(billing);

// The feature master (AIV-P5-039): platform data like the master-data catalogue, so no workspace_id and no personal
// data (tenancy.test.ts GLOBAL_TABLES). The key is the row's identity and is never updated (column grants in
// grants.sql); the app can add and edit a row, never delete one.
export const feature = billing.table(
  'feature',
  {
    key: text('key').primaryKey(),
    label: text('label').notNull(),
    group: text('group').$type<FeatureGroup>().notNull(),
    type: text('type').$type<FeatureType>().notNull(),
    // The pages, buttons, emails and API calls it guards, in the order the operator wrote them.
    routes: text('routes').array().notNull(),
    // Display order within the list; a new feature goes last.
    position: integer('position').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    check('feature_key_check', sql`${t.key} ~ '^[a-z][a-z0-9]*(\\.[a-z][a-z0-9]*)+$'`),
    check('feature_label_check', sql`btrim(${t.label}) <> ''`),
    check('feature_routes_check', sql`cardinality(${t.routes}) > 0`),
    check(
      'feature_group_check',
      sql`${t.group} in (${sql.join(
        FEATURE_GROUPS.map((g) => sql.raw(`'${g}'`)),
        sql`, `,
      )})`,
    ),
    check(
      'feature_type_check',
      sql`${t.type} in (${sql.join(
        FEATURE_TYPES.map((v) => sql.raw(`'${v}'`)),
        sql`, `,
      )})`,
    ),
  ],
);

const oneOf = (values: readonly string[]) => sql.raw(`in (${values.map((v) => `'${v}'`).join(', ')})`);

// Plans (AIV-P5-027): platform data, no workspace_id and no personal data (tenancy.test.ts GLOBAL_TABLES). A draft's
// content can be edited (AIV-P5-077); once on sale a trigger (migration 0013) refuses any change to the row, and a price
// change with notice is AIV-P5-072 (#1388). Never changed: id, audience, created_at (column grants in grants.sql).
export const plan = billing.table(
  'plan',
  {
    id: uuid('id').primaryKey(),
    audience: text('audience').$type<Plan['audience']>().notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    // AIV-P5-076. A free trial or a plan by agreement has no price: null, never a 0 that means free.
    pricing: text('pricing').$type<Plan['pricing']>().notNull().default('list'),
    // Integer minor units and the one currency (AGENTS.md 3.8).
    priceAmountMinor: integer('price_amount_minor'),
    yearlyPriceAmountMinor: integer('yearly_price_amount_minor'),
    currency: text('currency').notNull(),
    period: text('period').$type<NonNullable<Plan['period']>>(),
    vat: text('vat').$type<Plan['vat']>().notNull(),
    trialDays: integer('trial_days'),
    // No limit is its own flag, so a forgotten count can never read as unlimited.
    membersIncluded: integer('members_included'),
    membersUnlimited: boolean('members_unlimited').notNull().default(false),
    liveJobs: integer('live_jobs'),
    liveJobsUnlimited: boolean('live_jobs_unlimited').notNull().default(false),
    extraMemberAmountMinor: integer('extra_member_amount_minor'),
    eligibility: text('eligibility').$type<NonNullable<Plan['eligibility']>>(),
    endsAfterMonths: integer('ends_after_months'),
    onSaleFrom: date('on_sale_from', { mode: 'string' }),
    visibility: text('visibility').$type<Plan['visibility']>().notNull(),
    status: text('status').$type<Plan['status']>().notNull(),
    // AIV-P5-042: the one plan a workspace with no running subscription reads (ADR-023 point 9).
    isDefault: boolean('is_default').notNull().default(false),
    // AIV-P2-240: soft delete, never a DELETE. `ever_on_sale` is set by the trigger and keeps a restored draft frozen.
    everOnSale: boolean('ever_on_sale').notNull().default(false),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: uuid('deleted_by'),
    deleteReason: text('delete_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('plan_default_key')
      .on(t.isDefault)
      .where(sql`${t.isDefault}`),
    check(
      'plan_default_check',
      sql`not ${t.isDefault} or (${t.audience} = 'workspace' and ${t.status} = 'on_sale' and ${t.deletedAt} is null)`,
    ),
    check(
      'plan_deleted_check',
      sql`(${t.deletedAt} is null) = (${t.deletedBy} is null) and (${t.deletedAt} is null) = (${t.deleteReason} is null)`,
    ),
    check('plan_audience_check', sql`${t.audience} ${oneOf(PLAN_AUDIENCES)}`),
    check('plan_currency_check', sql`${t.currency} = ${sql.raw(`'${CURRENCY}'`)}`),
    check('plan_period_check', sql`${t.period} ${oneOf(PLAN_PERIODS)}`),
    check('plan_vat_check', sql`${t.vat} ${oneOf(PLAN_VAT)}`),
    check('plan_visibility_check', sql`${t.visibility} ${oneOf(PLAN_VISIBILITY)}`),
    check('plan_status_check', sql`${t.status} ${oneOf(PLAN_STATUSES)}`),
    check('plan_eligibility_check', sql`${t.eligibility} is null or ${t.eligibility} ${oneOf(PLAN_ELIGIBILITY)}`),
    check(
      'plan_amounts_check',
      sql`${t.priceAmountMinor} >= 0 and coalesce(${t.yearlyPriceAmountMinor}, 0) >= 0 and coalesce(${t.extraMemberAmountMinor}, 0) >= 0`,
    ),
    // A workspace plan has its limits and no candidate fields; a candidate plan the reverse, and VAT is always included.
    check(
      'plan_audience_fields_check',
      sql`(${t.audience} = 'workspace' and ${t.trialDays} is not null and ${t.eligibility} is null and ${t.endsAfterMonths} is null and ${t.onSaleFrom} is null)
        or (${t.audience} = 'candidate' and ${t.vat} = 'included' and ${t.trialDays} is null and ${t.membersIncluded} is null and ${t.liveJobs} is null and ${t.extraMemberAmountMinor} is null and ${t.eligibility} is not null)`,
    ),
    check('plan_name_check', sql`btrim(${t.name}) <> '' and btrim(${t.description}) <> ''`),
    check('plan_trial_check', sql`${t.trialDays} is null or ${t.trialDays} in (${sql.raw(TRIAL_DAYS.join(', '))})`),
    check(
      'plan_limits_check',
      sql`coalesce(${t.membersIncluded}, 1) >= 1 and coalesce(${t.liveJobs}, 1) >= 1 and coalesce(${t.endsAfterMonths}, 1) between 1 and 60`,
    ),
    // coalesce: a null period would make the comparison null, which a check constraint lets through.
    check(
      'plan_yearly_check',
      sql`coalesce(${t.period} = 'monthly_and_yearly', false) = (${t.yearlyPriceAmountMinor} is not null)`,
    ),
    check('plan_pricing_check', sql`${t.pricing} ${oneOf(PLAN_PRICING)}`),
    check('plan_pricing_audience_check', sql`${t.pricing} = 'list' or ${t.audience} = 'workspace'`),
    check('plan_price_check', sql`(${t.pricing} = 'list') = (${t.priceAmountMinor} is not null)`),
    check(
      'plan_pricing_period_check',
      sql`case ${t.pricing} when 'free_trial' then ${t.period} is null when 'by_agreement' then coalesce(${t.period} = 'yearly', false) else ${t.period} is not null end`,
    ),
    check(
      'plan_pricing_trial_check',
      sql`case ${t.pricing} when 'free_trial' then coalesce(${t.trialDays} > 0, false) when 'by_agreement' then coalesce(${t.trialDays} = 0, false) else true end`,
    ),
    check(
      'plan_extra_member_check',
      sql`${t.extraMemberAmountMinor} is null or (${t.pricing} = 'list' and not ${t.membersUnlimited})`,
    ),
    // A workspace plan has a count or no limit, exactly one of them; a candidate plan has neither.
    check(
      'plan_members_unlimited_check',
      sql`case ${t.audience} when 'workspace' then ${t.membersUnlimited} = (${t.membersIncluded} is null) else not ${t.membersUnlimited} end`,
    ),
    check(
      'plan_live_jobs_unlimited_check',
      sql`case ${t.audience} when 'workspace' then ${t.liveJobsUnlimited} = (${t.liveJobs} is null) else not ${t.liveJobsUnlimited} end`,
    ),
  ],
);

// What a plan says about each feature of the master (AIV-P5-040): platform data like `plan`, saved with the plan and
// never changed (column grants in grants.sql). A plan's own Members and Live jobs are columns of `plan`, so
// `core.members` and `core.jobs` have no row here: one stored value, not two. The feature must exist in the master
// (foreign key, same module); that its value fits the master's type is checked by `checkPlan`.
// shortcut: that a candidate plan has no feature rows is enforced by `checkPlan` only, not the database (a hand-written insert
// can add one, as the draft-only trigger's test does); add a trigger on the plan's audience when anything reads a
// candidate plan's features.
export const planFeature = billing.table(
  'plan_feature',
  {
    planId: uuid('plan_id')
      .notNull()
      .references(() => plan.id),
    featureKey: text('feature_key')
      .notNull()
      .references(() => feature.key),
    kind: text('kind').$type<FeatureValue['kind']>().notNull(),
    // A limit or a monthly quota; null for a switch.
    numberValue: integer('number_value'),
    // An add-on's price a month in integer minor units and the one currency (AGENTS.md 3.8); null unless kind is addon.
    addonPriceAmountMinor: integer('addon_price_amount_minor'),
    addonCurrency: text('addon_currency'),
    // What one unit above a monthly quota costs where the plan sells overage (AIV-P5-081); null: work waits at the quota.
    overageAmountMinor: integer('overage_amount_minor'),
    overageCurrency: text('overage_currency'),
  },
  (t) => [
    primaryKey({ columns: [t.planId, t.featureKey] }),
    check('plan_feature_kind_check', sql`${t.kind} in ('number', 'off', 'on', 'addon')`),
    check(
      'plan_feature_value_check',
      sql`(${t.kind} = 'number') = (${t.numberValue} is not null) and coalesce(${t.numberValue}, 0) >= 0`,
    ),
    // A price of 0 is not an add-on (the operator means On).
    check(
      'plan_feature_addon_check',
      sql`(${t.kind} = 'addon') = (${t.addonPriceAmountMinor} is not null) and (${t.kind} = 'addon') = (${t.addonCurrency} is not null) and coalesce(${t.addonPriceAmountMinor}, 1) > 0 and coalesce(${t.addonCurrency}, ${sql.raw(`'${CURRENCY}'`)}) = ${sql.raw(`'${CURRENCY}'`)}`,
    ),
    // Members and Live jobs are the plan row's own fields: one stored value, so no row here (AIV-P5-040).
    check('plan_feature_key_check', sql`${t.featureKey} not ${oneOf(PLAN_ROW_FEATURES)}`),
    // Overage is a price above 0 on a number, and only for the quotas that sell it (that the plan is a draft is the
    // plan_feature_draft_only trigger's rule, as for every other value).
    check(
      'plan_feature_overage_check',
      sql`(${t.overageAmountMinor} is null) = (${t.overageCurrency} is null) and coalesce(${t.overageAmountMinor}, 1) > 0 and coalesce(${t.overageCurrency}, ${sql.raw(`'${CURRENCY}'`)}) = ${sql.raw(`'${CURRENCY}'`)} and (${t.overageAmountMinor} is null or (${t.kind} = 'number' and ${t.featureKey} ${oneOf(OVERAGE_FEATURES)}))`,
    ),
  ],
);

// Countries and VAT master data (AIV-P5-074): platform data like the feature master (no workspace_id, no personal data;
// tenancy.test.ts GLOBAL_TABLES), but append-only: a trigger (migration 0005) refuses UPDATE, DELETE and TRUNCATE on both
// tables for every role, so a published version never changes. A save adds one version and the one rule it changes.
export const vatVersion = billing.table(
  'vat_version',
  {
    id: uuid('id').primaryKey(),
    version: integer('version').notNull().unique(),
    // The operator's identity user id, or `system:seed` (opaque, never a name).
    publishedBy: text('published_by').notNull(),
    reason: text('reason').notNull(),
    // From the injected clock (AGENTS.md 3.9).
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
  },
  (t) => [check('vat_version_reason_check', sql`btrim(${t.reason}) <> ''`)],
);

export const vatRule = billing.table(
  'vat_rule',
  {
    version: integer('version')
      .notNull()
      .references(() => vatVersion.version),
    // ISO 3166-1 alpha-2, lower case.
    countryKey: text('country_key').notNull(),
    label: text('label').notNull(),
    treatment: text('treatment').$type<VatTreatmentKind>().notNull(),
    // Basis points, 500 = 5%; null for reverse charge.
    rateBp: integer('rate_bp'),
    // ISO 4217.
    currency: text('currency').notNull(),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
    retired: boolean('retired').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.version, t.countryKey] }),
    check('vat_rule_key_check', sql`${t.countryKey} ~ '^[a-z]{2}$'`),
    check('vat_rule_label_check', sql`btrim(${t.label}) <> ''`),
    check('vat_rule_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      'vat_rule_treatment_check',
      sql`${t.treatment} in (${sql.join(
        VAT_TREATMENTS.map((v) => sql.raw(`'${v}'`)),
        sql`, `,
      )})`,
    ),
    check(
      'vat_rule_rate_check',
      sql`(${t.treatment} = 'standard' and ${t.rateBp} between 0 and ${sql.raw(String(MAX_RATE_BP))}) or (${t.treatment} = 'reverse_charge' and ${t.rateBp} is null)`,
    ),
  ],
);

// Workspace subscriptions (AIV-P5-028): what a workspace buys, started by an operator. Platform data like `plan`: the
// workspace is an opaque id with no foreign key (another module owns it), and the row holds no personal data and nothing
// a tenant wrote, so it has no tenant policy (tenancy.test.ts GLOBAL_TABLES, ADR-012 point 6). It never goes, and
// only its end changes (column grants in grants.sql, AIV-P5-079): add-ons and overrides are #1355 (AIV-P5-041).
// One subscription per workspace that is not soft-deleted (AIV-P2-240); the request key makes confirming twice create once.
export const workspaceSubscription = billing.table(
  'workspace_subscription',
  {
    id: uuid('id').primaryKey(),
    requestKey: uuid('request_key').notNull(),
    workspaceId: uuid('workspace_id').notNull(),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plan.id),
    members: integer('members').notNull(),
    period: text('period').$type<SubscriptionPeriod>().notNull(),
    startsOn: date('starts_on', { mode: 'string' }).notNull(),
    payment: text('payment').$type<PaymentMethod>().notNull(),
    // The VAT version the rate came from and the rate itself, so a later change never alters this subscription.
    vatVersionId: uuid('vat_version_id')
      .notNull()
      .references(() => vatVersion.id),
    vatRateBp: integer('vat_rate_bp').notNull(),
    // An operator ends it on a day (AIV-P5-079): from `ends_on` (a Gulf day) the workspace reads the default plan. It ends by
    // being read after that day, never by a job (ADR-023 point 4), and never from the state of an invoice (point 6).
    status: text('status').$type<'active' | 'ended'>().notNull().default('active'),
    endsOn: date('ends_on', { mode: 'string' }),
    // The trial's last day that subscribing cleared, so deleting a subscription made by mistake gives it back.
    trialEndedOn: date('trial_ended_on', { mode: 'string' }),
    // AIV-P2-240: soft delete; the row and everything under it stays.
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: uuid('deleted_by'),
    deleteReason: text('delete_reason'),
    // From the injected clock (AGENTS.md 3.9).
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    check(
      'workspace_subscription_deleted_check',
      sql`(${t.deletedAt} is null) = (${t.deletedBy} is null) and (${t.deletedAt} is null) = (${t.deleteReason} is null)`,
    ),
    check('workspace_subscription_status_check', sql`${t.status} in ('active', 'ended')`),
    check('workspace_subscription_ends_on_check', sql`(${t.status} = 'ended') = (${t.endsOn} is not null)`),
    unique('workspace_subscription_request_key_key').on(t.requestKey),
    uniqueIndex('workspace_subscription_workspace_key')
      .on(t.workspaceId)
      .where(sql`${t.deletedAt} is null`),
    check('workspace_subscription_members_check', sql`${t.members} between 1 and ${sql.raw(String(MAX_MEMBERS))}`),
    check('workspace_subscription_period_check', sql`${t.period} ${oneOf(SUBSCRIPTION_PERIODS)}`),
    check('workspace_subscription_payment_check', sql`${t.payment} ${oneOf(PAYMENT_METHODS)}`),
    check('workspace_subscription_vat_check', sql`${t.vatRateBp} between 0 and ${sql.raw(String(MAX_RATE_BP))}`),
  ],
);

// A change of plan or seats (AIV-P5-057): one more row, never an update, so the subscription as it started stays on record.
// The terms on a day are the newest row (by `seq`) whose `effective_on` has come, else the subscription's own (ADR-023
// point 4). Platform data like the subscription: opaque ids, no personal data.
export const subscriptionChange = billing.table(
  'subscription_change',
  {
    id: uuid('id').primaryKey(),
    /** The order changes were recorded in: the newest one that has started wins. */
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity().notNull(),
    requestKey: uuid('request_key').notNull(),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => workspaceSubscription.id),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plan.id),
    members: integer('members').notNull(),
    effectiveOn: date('effective_on', { mode: 'string' }).notNull(),
    vatVersionId: uuid('vat_version_id')
      .notNull()
      .references(() => vatVersion.id),
    vatRateBp: integer('vat_rate_bp').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    unique('subscription_change_request_key_key').on(t.requestKey),
    index('subscription_change_subscription_idx').on(t.subscriptionId, t.seq),
    check('subscription_change_members_check', sql`${t.members} between 1 and ${sql.raw(String(MAX_MEMBERS))}`),
    check('subscription_change_vat_check', sql`${t.vatRateBp} between 0 and ${sql.raw(String(MAX_RATE_BP))}`),
  ],
);

// Add-ons a subscription takes and the values agreed for it (AIV-P5-041): platform data like the subscription (no tenant
// policy, no personal data; the workspace is the subscription's). Never changed or removed yet (grants.sql): changing
// them on an existing subscription is AIV-P5-057 (#1366).
export const subscriptionAddon = billing.table(
  'subscription_addon',
  {
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => workspaceSubscription.id),
    featureKey: text('feature_key')
      .notNull()
      .references(() => feature.key),
  },
  (t) => [primaryKey({ columns: [t.subscriptionId, t.featureKey] })],
);

export const subscriptionOverride = billing.table(
  'subscription_override',
  {
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => workspaceSubscription.id),
    featureKey: text('feature_key')
      .notNull()
      .references(() => feature.key),
    kind: text('kind').$type<OverrideValue['kind']>().notNull(),
    numberValue: integer('number_value'),
    // The last day it is on (a Gulf day). It ends by being read after that day, never by a job (ADR-023 point 4).
    endsOn: date('ends_on', { mode: 'string' }).notNull(),
  },
  (t) => [
    // shortcut: one override a feature, ended ones included; renewing one is AIV-P5-057's (#1366) to decide.
    primaryKey({ columns: [t.subscriptionId, t.featureKey] }),
    check('subscription_override_kind_check', sql`${t.kind} in ('number', 'off', 'on')`),
    check(
      'subscription_override_value_check',
      sql`(${t.kind} = 'number') = (${t.numberValue} is not null) and coalesce(${t.numberValue}, 0) >= 0`,
    ),
  ],
);

// Monthly usage meters (AIV-P5-045). Unlike the tables above these are workspace-owned, with row-level security. Ids,
// counts and money only: no personal data. `usage_item` is what was counted, so nothing counts twice; its id is the
// metered record's own (an application for `evidence.checks`), never a foreign key.
export const usageItem = billing
  .table(
    'usage_item',
    {
      workspaceId: uuid('workspace_id').notNull(),
      featureKey: text('feature_key').notNull(),
      itemId: uuid('item_id').notNull(),
      // The calendar month, `YYYY-MM`, in the workspace's time zone.
      month: text('month').notNull(),
      countedAt: timestamp('counted_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.featureKey, t.itemId] }),
      tenantPolicy('usage_item_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// One row per workspace, feature and month: the count, and the part above the quota for an invoice (AIV-P5-047).
export const usageMeter = billing
  .table(
    'usage_meter',
    {
      workspaceId: uuid('workspace_id').notNull(),
      featureKey: text('feature_key').notNull(),
      month: text('month').notNull(),
      used: integer('used').notNull(),
      overageUnits: integer('overage_units').notNull(),
      // Integer minor units and the one currency (AGENTS.md 3.8).
      overageAmountMinor: integer('overage_amount_minor').notNull(),
      overageCurrency: text('overage_currency').$type<typeof CURRENCY>().notNull().default(CURRENCY),
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.featureKey, t.month] }),
      check('usage_meter_month_check', sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
      check(
        'usage_meter_counts_check',
        sql`${t.used} >= 0 and ${t.overageUnits} between 0 and ${t.used} and ${t.overageAmountMinor} >= 0`,
      ),
      check('usage_meter_currency_check', sql`${t.overageCurrency} = ${sql.raw(`'${CURRENCY}'`)}`),
      tenantPolicy('usage_meter_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// Who pays for Plus and since when (AIV-P2-222): the dashboard's list, platform data with no tenant policy. It holds no
// account id, so it says nothing about a person. The Stripe webhook writes it (AIV-P2-228), and the example seed. A
// complimentary Plus never does, because nobody pays for it.
export const plusMember = billing.table(
  'plus_member',
  {
    id: uuid('id').primaryKey(),
    startedOn: date('started_on', { mode: 'string' }).notNull(),
    /** The first day they no longer pay; null while they do. */
    endedOn: date('ended_on', { mode: 'string' }),
    /** What they pay a month, without VAT. */
    netMinor: integer('net_minor').notNull(),
    leaveReason: text('leave_reason').$type<LeaveReason>(),
    /** Invented by the seed. */
    example: boolean('example').notNull().default(false),
  },
  (t) => [
    check('plus_member_net_check', sql`${t.netMinor} > 0`),
    check('plus_member_ended_check', sql`${t.endedOn} is null or ${t.endedOn} > ${t.startedOn}`),
    check('plus_member_reason_check', sql`${t.leaveReason} is null or ${t.leaveReason} ${oneOf(LEAVE_REASONS)}`),
  ],
);

// Credalent's own legal and bank details, printed on every invoice (AIV-P5-046): one row, platform data an operator
// types. No row until finance has filled it in.
export const financeSettings = billing.table(
  'finance_settings',
  {
    id: integer('id').primaryKey().default(1),
    legalName: text('legal_name').notNull(),
    address: text('address').notNull(),
    trn: text('trn').notNull(),
    accountName: text('account_name').notNull(),
    iban: text('iban').notNull(),
    billingEmail: text('billing_email').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    check('finance_settings_one_row_check', sql`${t.id} = 1`),
    check('finance_settings_trn_check', sql`${t.trn} ~ '^[0-9]{15}$'`),
  ],
);

// Who a workspace's invoices are made out to, and who gets them (AIV-P5-046): the customer's business contact, never a
// candidate. Workspace-owned, with row-level security.
export const billingDetails = billing
  .table(
    'billing_details',
    {
      workspaceId: uuid('workspace_id').primaryKey(),
      legalName: text('legal_name').notNull(),
      address: text('address').notNull(),
      /** Which rule of the countries and VAT master its invoices follow (AIV-P5-074). */
      countryKey: text('country_key').notNull().default(VAT_COUNTRY),
      trn: text('trn'),
      contactName: text('contact_name').notNull(),
      contactEmail: text('contact_email').notNull(),
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      check('billing_details_country_check', sql`${t.countryKey} ~ '^[a-z]{2}$'`),
      // Another country's tax number has its own shape.
      check('billing_details_trn_check', sql`${t.countryKey} <> 'ae' or ${t.trn} ~ '^[0-9]{15}$'`),
      tenantPolicy('billing_details_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// The last number given in each yearly series (ADR-032 point 4). Platform data: a series runs across workspaces. The row
// stays locked until the invoice that took the number commits, so a number is never skipped or given twice.
export const invoiceSeries = billing.table(
  'invoice_series',
  { series: text('series').primaryKey(), last: integer('last').notNull() },
  (t) => [check('invoice_series_last_check', sql`${t.last} >= 1`)],
);

// Invoices and credit notes (AIV-P5-047, AIV-P5-069): workspace-owned, with row-level security. The triggers of the
// invoice guards migration refuse any change to what an issued one says, for every role.
export const invoice = billing
  .table(
    'invoice',
    {
      id: uuid('id').primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      kind: text('kind').$type<InvoiceKind>().notNull(),
      status: text('status').$type<InvoiceStatus>().notNull().default('draft'),
      /** Given when it is issued, never to a draft; one whose send was undone keeps its number. */
      number: text('number'),
      subscriptionId: uuid('subscription_id').references(() => workspaceSubscription.id),
      /** The first day of the subscription month it bills: one invoice for each. */
      subscriptionMonth: date('subscription_month', { mode: 'string' }),
      periodFrom: date('period_from', { mode: 'string' }).notNull(),
      periodTo: date('period_to', { mode: 'string' }).notNull(),
      termsDays: integer('terms_days').$type<InvoiceTerms>().notNull(),
      issuedOn: date('issued_on', { mode: 'string' }),
      dueOn: date('due_on', { mode: 'string' }),
      vatVersionId: uuid('vat_version_id')
        .notNull()
        .references(() => vatVersion.id),
      vatRateBp: integer('vat_rate_bp').notNull(),
      currency: text('currency').$type<typeof CURRENCY>().notNull().default(CURRENCY),
      subtotalMinor: bigint('subtotal_minor', { mode: 'number' }).notNull(),
      vatMinor: bigint('vat_minor', { mode: 'number' }).notNull(),
      /** Who it was from and to when it was issued, so later settings never change it. */
      issuedAs: jsonb('issued_as').$type<IssuedAs>(),
      // shortcut: the issued PDF (about 5 KB) is kept in the row, so it commits or rolls back with the send and stays under
      // row-level security; move it to Blob if PDFs grow past a few hundred KB.
      pdf: bytea('pdf'),
      sentAt: timestamp('sent_at', { withTimezone: true }),
      paidOn: date('paid_on', { mode: 'string' }),
      paidReference: text('paid_reference'),
      remindedAt: timestamp('reminded_at', { withTimezone: true }),
      /** The last confirmed action's key, so confirming twice does it once; also what its email was queued for. */
      requestKey: uuid('request_key'),
      creditsInvoiceId: uuid('credits_invoice_id').references((): AnyPgColumn => invoice.id),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      unique('invoice_number_key').on(t.number),
      unique('invoice_request_key_key').on(t.requestKey),
      unique('invoice_subscription_month_key').on(t.subscriptionId, t.subscriptionMonth),
      index('invoice_workspace_idx').on(t.workspaceId, t.createdAt),
      index('invoice_credits_idx').on(t.creditsInvoiceId),
      check('invoice_kind_check', sql`${t.kind} ${oneOf(INVOICE_KINDS)}`),
      check('invoice_status_check', sql`${t.status} ${oneOf(INVOICE_STATUSES)}`),
      check('invoice_terms_check', sql`${t.termsDays} in (0, 14, 30)`),
      check('invoice_period_check', sql`${t.periodTo} >= ${t.periodFrom}`),
      check('invoice_currency_check', sql`${t.currency} = ${sql.raw(`'${CURRENCY}'`)}`),
      check('invoice_amounts_check', sql`${t.subtotalMinor} >= 0 and ${t.vatMinor} >= 0`),
      check('invoice_vat_check', sql`${t.vatRateBp} between 0 and ${sql.raw(String(MAX_RATE_BP))}`),
      check(
        'invoice_issued_check',
        sql`${t.status} = 'draft' or (${t.number} is not null and ${t.issuedOn} is not null and ${t.dueOn} is not null and ${t.sentAt} is not null and ${t.issuedAs} is not null and ${t.pdf} is not null)`,
      ),
      check('invoice_paid_check', sql`(${t.status} = 'paid') = (${t.paidOn} is not null)`),
      check('invoice_subscription_check', sql`(${t.subscriptionId} is null) = (${t.subscriptionMonth} is null)`),
      check('invoice_credits_check', sql`(${t.kind} = 'credit_note') = (${t.creditsInvoiceId} is not null)`),
      tenantPolicy('invoice_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

export const invoiceLine = billing
  .table(
    'invoice_line',
    {
      id: uuid('id').primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      invoiceId: uuid('invoice_id')
        .notNull()
        .references(() => invoice.id),
      position: integer('position').notNull(),
      kind: text('kind').$type<LineKind>().notNull(),
      name: text('name'),
      included: integer('included'),
      quantity: integer('quantity').notNull(),
      unitMinor: bigint('unit_minor', { mode: 'number' }).notNull(),
      /** On a credit note: the invoice's line it takes back. */
      creditsLineId: uuid('credits_line_id').references((): AnyPgColumn => invoiceLine.id),
    },
    (t) => [
      unique('invoice_line_position_key').on(t.invoiceId, t.position),
      check('invoice_line_kind_check', sql`${t.kind} ${oneOf(LINE_KINDS)}`),
      check('invoice_line_amount_check', sql`${t.quantity} >= 1 and ${t.unitMinor} >= 0`),
      tenantPolicy('invoice_line_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();
