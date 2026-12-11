import { candidateAccountPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import { boolean, check, date, integer, pgSchema, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { FEATURE_GROUPS, FEATURE_TYPES, type FeatureGroup, type FeatureType } from '../domain/feature.ts';
import { MAX_RATE_BP, VAT_TREATMENTS, type VatTreatmentKind } from '../domain/vat.ts';
import { SUBSCRIPTION_STATUSES, type SubscriptionStatus } from '../domain/subscription.ts';

export const billing = pgSchema('billing');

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
