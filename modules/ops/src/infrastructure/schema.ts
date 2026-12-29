import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { AUDIENCES, SOURCES, type MonthFields } from '../domain/business.ts';
import { OPERATOR_ROLES } from '../domain/permissions.ts';
import { ROLE_REQUEST_STATUSES } from '../domain/roleRequests.ts';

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
    // The day the owner decides whether to start charging (AIV-P2-222); null until one is set.
    decisionOn: date('decision_on', { mode: 'string' }),
    // The scoring quality alert lines (AIV-P5-024, domain/settings.ts): percents, and disputes in a month.
    agreementMin: integer('agreement_min').notNull().default(70),
    overridesMax: integer('overrides_max').notNull().default(25),
    disputesMax: integer('disputes_max').notNull().default(2),
    // The operator's identity user id (opaque, ADR-009); null until an operator first changes a setting.
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('platform_setting_single_row', sql`${t.id}`),
    check(
      'platform_setting_alert_lines_check',
      sql`${t.agreementMin} between 0 and 100 and ${t.overridesMax} between 0 and 100 and ${t.disputesMax} between 0 and 1000`,
    ),
  ],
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

// Each operator's own bell (AIV-P2-230, ADR-028 point 11): when they last opened it, and whether they want its email
// (AIV-P2-231). Platform data with no workspace (tenancy.test.ts GLOBAL_TABLES): an opaque user id, a time and a switch.
export const operatorBell = ops.table('operator_bell', {
  userId: uuid('user_id').primaryKey(),
  seenAt: timestamp('seen_at', { withTimezone: true }),
  email: boolean().notNull().default(true),
});

// The scoring model change log (AIV-P5-073): a person's sentence per released version. Platform data with no workspace
// and nobody's personal data (tenancy.test.ts GLOBAL_TABLES). Never deleted; only the sentence is ever corrected.
export const modelChangeLog = ops.table(
  'model_change_log',
  {
    id: uuid().primaryKey().defaultRandom(),
    // YYYY.MM, one entry each.
    version: text().notNull().unique(),
    releasedOn: date('released_on', { mode: 'string' }).notNull(),
    sentence: text().notNull(),
    // Prompt template versions from @credalent/ai's released list; checked on the way in.
    templateVersions: jsonb('template_versions').$type<string[]>().notNull(),
    // The operator's identity user id (opaque, ADR-009).
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    check('model_change_log_version_check', sql`${t.version} ~ '^20[0-9]{2}\\.(0[1-9]|1[0-2])$'`),
    check('model_change_log_sentence_check', sql`char_length(${t.sentence}) between 1 and 240`),
  ],
);

const oneOf = (values: readonly string[]) => sql.raw(`(${values.map((v) => `'${v}'`).join(', ')})`);

// The business dashboard (AIV-P2-222, ADR-031): platform data with no workspace and no personal data
// (tenancy.test.ts GLOBAL_TABLES). `example` marks rows the seed invented.

// What an Owner typed for one month: costs, cash, marketing spend and goals. Checked by monthFieldsSchema on the way in.
export const businessMonth = ops.table(
  'business_month',
  {
    month: text().primaryKey(),
    costs: jsonb().$type<MonthFields['costs']>(),
    bankMinor: bigint('bank_minor', { mode: 'number' }),
    spend: jsonb().$type<MonthFields['spend']>(),
    goals: jsonb().$type<MonthFields['goals']>(),
    example: boolean().notNull().default(false),
    // The operator's identity user id (opaque, ADR-009).
    updatedBy: uuid('updated_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (t) => [check('business_month_check', sql`${t.month} ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'`)],
);

// How many visits and sign-ups a Gulf day had, by audience and source word: counts only, never who.
export const visitDay = ops.table(
  'visit_day',
  {
    day: date({ mode: 'string' }).notNull(),
    audience: text({ enum: AUDIENCES }).notNull(),
    source: text({ enum: SOURCES }).notNull(),
    example: boolean().notNull().default(false),
    visits: integer().notNull().default(0),
    signUps: integer('sign_ups').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.audience, t.source, t.example] }),
    check('visit_day_audience_check', sql`${t.audience} in ${oneOf(AUDIENCES)}`),
    check('visit_day_source_check', sql`${t.source} in ${oneOf(SOURCES)}`),
    check('visit_day_counts_check', sql`${t.visits} >= 0 and ${t.signUps} >= 0`),
  ],
);

// Where a company came from, noted once at its sign-up: an opaque workspace id and a source word.
export const companySource = ops.table(
  'company_source',
  { workspaceId: uuid('workspace_id').primaryKey(), source: text({ enum: SOURCES }).notNull() },
  (t) => [check('company_source_check', sql`${t.source} in ${oneOf(SOURCES)}`)],
);

// An invitation to the operator team (AIV-P2-202): one email, one role, an optional last day. Platform data with no
// workspace (tenancy.test.ts GLOBAL_TABLES). It holds an employee's email, never a candidate's or a customer's, and only
// the SHA-256 of its single-use link, so a database read never yields a working link.
export const operatorInvitation = ops.table(
  'operator_invitation',
  {
    id: uuid().primaryKey().defaultRandom(),
    email: text().notNull(),
    role: text({ enum: OPERATOR_ROLES }).notNull(),
    lastDay: date('last_day', { mode: 'string' }),
    // The inviter's identity user id (opaque).
    invitedBy: uuid('invited_by').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    // Created or last sent + 7 days, from the injected clock.
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    // "Take back", or closed by a new invitation to the same address after it expired.
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    check('operator_invitation_email_lower', sql`${t.email} = lower(${t.email})`),
    // Must list exactly OPERATOR_ROLES (domain/permissions.ts); changing it needs a new migration.
    check(
      'operator_invitation_role_check',
      sql`${t.role} in ('owner', 'admin', 'sales', 'marketing', 'support', 'quality', 'view_only')`,
    ),
    check('operator_invitation_owner_no_last_day', sql`${t.role} <> 'owner' or ${t.lastDay} is null`),
    check('operator_invitation_closed_once', sql`${t.acceptedAt} is null or ${t.revokedAt} is null`),
    // One open invitation per address: confirming twice, or two people inviting at once, makes one.
    uniqueIndex('operator_invitation_open_idx')
      .on(t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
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
    // `withdrawn`: taken back by the person who asked (AIV-P2-227).
    decision: text({ enum: ['agreed', 'refused', 'expired', 'withdrawn'] }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    // Set with the agreement, in the transaction of the change it allowed: a request is used once.
    usedAt: timestamp('used_at', { withTimezone: true }),
  },
  (t) => [
    // Never the same person as asker and decider (ADR-029 point 8), whatever the code above does; except that the asker,
    // and nobody else, takes their own request back (AIV-P2-227).
    check(
      'approval_request_two_people',
      sql`${t.decidedBy} is null or (${t.decidedBy} = ${t.askedBy}) = (${t.decision} is not distinct from 'withdrawn')`,
    ),
    check('approval_request_decision_check', sql`${t.decision} in ('agreed', 'refused', 'expired', 'withdrawn')`),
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

// A website visitor's "Tell us the role you need" (AIV-P5-016): platform data with no workspace
// (tenancy.test.ts GLOBAL_TABLES). It holds a prospective recruiter's name, work email and words, never a candidate's,
// and is deleted after 180 days. The email is lower-cased on the way in.
export const roleRequest = ops.table(
  'role_request',
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    email: text().notNull(),
    role: text().notNull(),
    note: text(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
    status: text({ enum: ROLE_REQUEST_STATUSES }).notNull().default('open'),
    // The operator's identity user id (opaque); null while open.
    decidedBy: uuid('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => [
    check('role_request_status_check', sql`${t.status} in ${oneOf(ROLE_REQUEST_STATUSES)}`),
    check(
      'role_request_decided_whole',
      sql`(${t.status} = 'open') = (${t.decidedBy} is null) and (${t.decidedBy} is null) = (${t.decidedAt} is null)`,
    ),
    // One open request per email, role and note: a retried send stores nothing more.
    uniqueIndex('role_request_open_idx')
      .on(sql`md5(${t.email} || chr(10) || ${t.role} || chr(10) || coalesce(${t.note}, ''))`)
      .where(sql`${t.status} = 'open'`),
    index('role_request_status_received_idx').on(t.status, t.receivedAt),
  ],
);
