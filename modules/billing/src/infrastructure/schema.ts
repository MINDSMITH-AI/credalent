import { candidateAccountPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import { check, integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { FEATURE_GROUPS, FEATURE_TYPES, type FeatureGroup, type FeatureType } from '../domain/feature.ts';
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
