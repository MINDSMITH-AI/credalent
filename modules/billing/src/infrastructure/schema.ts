import { candidateAccountPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import { check, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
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
