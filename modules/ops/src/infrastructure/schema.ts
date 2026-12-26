import { sql } from 'drizzle-orm';
import { boolean, check, date, jsonb, pgSchema, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { OPERATOR_ROLES } from '../domain/permissions.ts';

export const ops = pgSchema('ops');

// The platform settings the operators change from the console (AIV-P2-039, ADR-012 point 9): one row, keyed on a
// constant so a second row cannot exist. Not workspace-owned and holds no personal data (tenancy.test.ts
// GLOBAL_TABLES); migration 0001 inserts the row with the defaults, so a change always locks an existing row.
export const platformSetting = ops.table(
  'platform_setting',
  {
    id: boolean().primaryKey().default(true),
    // While on, a sign-up's workspace waits for an operator (workspaces.workspace.status = 'pending_approval').
    approvalRequired: boolean('approval_required').notNull().default(true),
    // The operator's identity user id (opaque, ADR-009); null until an operator first changes a setting.
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('platform_setting_single_row', sql`${t.id}`)],
);

// The operator team (AIV-P2-198, ADR-029 point 1): one row per person with one role. Platform data with no workspace
// (tenancy.test.ts GLOBAL_TABLES). It holds employees' emails, never a candidate's or a customer's.
export const operator = ops.table(
  'operator',
  {
    id: uuid().primaryKey().defaultRandom(),
    // Verified and lower-case, as the identity user's (ADR-009 point 4): what an invitation and the list are matched on.
    email: text().notNull().unique(),
    // The identity user id (opaque), known from the first console sign-in.
    userId: uuid('user_id').unique(),
    role: text({ enum: OPERATOR_ROLES }).notNull(),
    // The row was made at a sign-in for an Owner named in PLATFORM_OPERATOR_EMAILS: it holds their sign-in facts for the
    // team list and gives no access by itself, so taking the email off the list still ends their access.
    fromConfig: boolean('from_config').notNull().default(false),
    paused: boolean().notNull().default(false),
    // A UTC calendar day: access works through it and stops the next day.
    lastDay: date('last_day', { mode: 'string' }),
    // When a second factor was last proven at one of this person's sign-ins; null until then.
    mfaAt: timestamp('mfa_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('operator_email_lower', sql`${t.email} = lower(${t.email})`),
    // Must list exactly OPERATOR_ROLES (domain/permissions.ts); changing it needs a new migration.
    check(
      'operator_role_check',
      sql`${t.role} in ('owner', 'admin', 'sales', 'marketing', 'support', 'quality', 'view_only')`,
    ),
    check('operator_owner_no_last_day', sql`${t.role} <> 'owner' or ${t.lastDay} is null`),
  ],
);

// A second person's OK (AIV-P2-200, ADR-029 point 8): one operator asks for an action they may not do alone, another
// agrees or refuses. Platform data with no workspace (tenancy.test.ts GLOBAL_TABLES). `input` is what agreeing applies:
// opaque ids, enum values, numbers, the asker's reason and master data text; never a candidate's or a member's data.
export const approvalRequest = ops.table(
  'approval_request',
  {
    id: uuid().primaryKey().defaultRandom(),
    // An OperatorAction name (domain/permissions.ts); text, so a new action needs no migration.
    action: text().notNull(),
    input: jsonb().notNull(),
    // SHA-256 of the input with its keys sorted: the agree step applies only this action with exactly this input.
    inputHash: text('input_hash').notNull(),
    // Identity user ids (opaque).
    askedBy: uuid('asked_by').notNull(),
    askedAt: timestamp('asked_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    decidedBy: uuid('decided_by'),
    // `expired`: closed by the next identical ask after its 24 hours, by nobody, so that ask can be stored.
    decision: text({ enum: ['agreed', 'refused', 'expired'] }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    // Set with the agreement, in the transaction of the change it allowed: a request is used once.
    usedAt: timestamp('used_at', { withTimezone: true }),
  },
  (t) => [
    // Never the same person as asker and decider (ADR-029 point 8), whatever the code above does.
    check('approval_request_two_people', sql`${t.decidedBy} is null or ${t.decidedBy} <> ${t.askedBy}`),
    check('approval_request_decision_check', sql`${t.decision} in ('agreed', 'refused', 'expired')`),
    check(
      'approval_request_decided_whole',
      sql`(${t.decision} is null) = (${t.decidedAt} is null) and (${t.decidedBy} is not null) = (${t.decision} is not null and ${t.decision} <> 'expired')`,
    ),
    // Only an agreed request is used, and it is used when it is agreed.
    check(
      'approval_request_used_when_agreed',
      sql`(${t.usedAt} is not null) = (${t.decision} is not distinct from 'agreed')`,
    ),
    // One open request per action and input (AIV-P2-200 review): a second identical ask is answered with the first,
    // so no spare agreement is left to apply the same change again later.
    uniqueIndex('approval_request_open_idx')
      .on(t.action, t.inputHash)
      .where(sql`${t.decision} is null`),
  ],
);
