import { candidateAccountPolicy, tenantPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  MESSAGE_KINDS,
  PROBLEM_STATUSES,
  RATINGS,
  STATUSES,
  STUCK,
  SUBJECTS,
  type Context,
} from '../domain/request.ts';

export const support = pgSchema('support');
/** The public numbers, "CR-nnnn": a sequence, so two requests made at once never share one. */
export const requestNumbers = support.sequence('request_number', { startWith: 1000 });

const tz = { withTimezone: true } as const;
const oneOf = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

/** What a member's request and a candidate's question both are; each table adds whose it is. */
const requestColumns = () => ({
  id: uuid().primaryKey(),
  number: bigint({ mode: 'number' })
    .notNull()
    .default(sql`nextval('support.request_number')`),
  askerUserId: uuid('asker_user_id').notNull(),
  // Makes "Send" pressed twice one request.
  requestKey: uuid('request_key').notNull(),
  subject: text({ enum: SUBJECTS }).notNull(),
  // Both null once removed (ADR-028 point 5).
  title: text(),
  body: text(),
  stuck: text({ enum: STUCK }).notNull(),
  status: text({ enum: STATUSES }).notNull().default('received'),
  waiting: boolean().notNull().default(false),
  // The operator's identity user id (opaque, ADR-009).
  assigneeUserId: uuid('assignee_user_id'),
  // The known problem it is part of (AIV-P2-189).
  problemId: uuid('problem_id'),
  dueAt: timestamp('due_at', tz).notNull(),
  firstAnsweredAt: timestamp('first_answered_at', tz),
  teamReplies: integer('team_replies').notNull().default(0),
  rating: text({ enum: RATINGS }),
  ratedAt: timestamp('rated_at', tz),
  context: jsonb().$type<Context>().notNull(),
  createdAt: timestamp('created_at', tz).notNull(),
  updatedAt: timestamp('updated_at', tz).notNull(),
  closedAt: timestamp('closed_at', tz),
  // When it last became "fixed": 14 days without an answer close it, whatever else touched the row since.
  fixedAt: timestamp('fixed_at', tz),
});

type RequestChecked = Record<
  'subject' | 'stuck' | 'status' | 'rating' | 'closedAt' | 'fixedAt' | 'title' | 'body',
  AnyPgColumn
>;
/** `prefix` keeps the constraint names apart: a schema's names are unique. */
const requestChecks = (prefix: string, t: RequestChecked) => [
  check(`${prefix}_subject_check`, sql`${t.subject} in (${oneOf(SUBJECTS)})`),
  check(`${prefix}_stuck_check`, sql`${t.stuck} in (${oneOf(STUCK)})`),
  check(`${prefix}_status_check`, sql`${t.status} in (${oneOf(STATUSES)})`),
  check(`${prefix}_rating_check`, sql`${t.rating} in (${oneOf(RATINGS)})`),
  check(`${prefix}_closed_check`, sql`(${t.status} = 'closed') = (${t.closedAt} is not null)`),
  check(`${prefix}_fixed_check`, sql`(${t.status} = 'fixed') = (${t.fixedAt} is not null)`),
  check(`${prefix}_removed_check`, sql`(${t.title} is null) = (${t.body} is null)`),
];

export const request = support
  .table('request', { ...requestColumns(), workspaceId: uuid('workspace_id').notNull() }, (t) => [
    uniqueIndex('request_number_key').on(t.number),
    uniqueIndex('request_key_key').on(t.workspaceId, t.askerUserId, t.requestKey),
    index('request_asker_idx').on(t.workspaceId, t.askerUserId, t.updatedAt),
    ...requestChecks('request', t),
    tenantPolicy('request_tenant_isolation', t.workspaceId),
  ])
  .enableRLS();

/**
 * A candidate's question (AIV-P2-194): keyed on their account, never a workspace (ADR-009). Its asker is the account.
 */
export const candidateRequest = support
  .table('candidate_request', { ...requestColumns(), accountId: uuid('account_id').notNull() }, (t) => [
    uniqueIndex('candidate_request_number_key').on(t.number),
    uniqueIndex('candidate_request_key_key').on(t.accountId, t.requestKey),
    index('candidate_request_asked_idx').on(t.accountId, t.createdAt),
    ...requestChecks('candidate_request', t),
    candidateAccountPolicy('candidate_request_owner_isolation', t.accountId),
  ])
  .enableRLS();

const messageColumns = () => ({
  id: uuid().primaryKey(),
  kind: text({ enum: MESSAGE_KINDS }).notNull(),
  authorUserId: uuid('author_user_id').notNull(),
  key: uuid().notNull(),
  // Null once removed: it reads "Removed".
  body: text(),
  createdAt: timestamp('created_at', tz).notNull(),
  removedAt: timestamp('removed_at', tz),
});

export const message = support
  .table(
    'message',
    {
      ...messageColumns(),
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id')
        .notNull()
        .references(() => request.id, { onDelete: 'cascade' }),
    },
    (t) => [
      // Makes "Send" pressed twice one message; per author, so one person's key never answers another's send.
      uniqueIndex('message_key_key').on(t.requestId, t.authorUserId, t.key),
      index('message_request_idx').on(t.requestId, t.createdAt),
      check('message_kind_check', sql`${t.kind} in (${oneOf(MESSAGE_KINDS)})`),
      check('message_removed_check', sql`(${t.body} is null) = (${t.removedAt} is not null)`),
      tenantPolicy('message_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

/** The team's answers and notes on a candidate's question; a note is never returned to the candidate. */
export const candidateMessage = support
  .table(
    'candidate_message',
    {
      ...messageColumns(),
      accountId: uuid('account_id').notNull(),
      requestId: uuid('request_id')
        .notNull()
        .references(() => candidateRequest.id, { onDelete: 'cascade' }),
    },
    (t) => [
      uniqueIndex('candidate_message_key_key').on(t.requestId, t.authorUserId, t.key),
      index('candidate_message_request_idx').on(t.requestId, t.createdAt),
      check('candidate_message_kind_check', sql`${t.kind} in (${oneOf(MESSAGE_KINDS)})`),
      check('candidate_message_removed_check', sql`(${t.body} is null) = (${t.removedAt} is not null)`),
      candidateAccountPolicy('candidate_message_owner_isolation', t.accountId),
    ],
  )
  .enableRLS();

// The platform index (ADR-028 point 3): no workspace policy, so the console can order every workspace's requests. Opaque
// ids, enums, a count and times only, never anything somebody typed (tenancy.test.ts GLOBAL_TABLES). Written in the same
// transaction as every change of its request.
export const requestIndex = support.table(
  'request_index',
  {
    requestId: uuid('request_id').primaryKey(),
    // Whose request it is: a workspace's, or a candidate account's (AIV-P2-194). Exactly one.
    workspaceId: uuid('workspace_id'),
    candidateAccountId: uuid('candidate_account_id'),
    status: text({ enum: STATUSES }).notNull(),
    waiting: boolean().notNull(),
    assigneeUserId: uuid('assignee_user_id'),
    problemId: uuid('problem_id'),
    dueAt: timestamp('due_at', tz).notNull(),
    createdAt: timestamp('created_at', tz).notNull(),
    firstAnsweredAt: timestamp('first_answered_at', tz),
    closedAt: timestamp('closed_at', tz),
    fixedAt: timestamp('fixed_at', tz),
    teamReplies: integer('team_replies').notNull(),
    rating: text({ enum: RATINGS }),
    ratedAt: timestamp('rated_at', tz),
  },
  (t) => [
    index('request_index_status_idx').on(t.status, t.dueAt),
    index('request_index_workspace_idx').on(t.workspaceId, t.createdAt),
    check('request_index_owner_check', sql`num_nonnulls(${t.workspaceId}, ${t.candidateAccountId}) = 1`),
    index('request_index_problem_idx').on(t.problemId),
  ],
);

// The team's saved answers (AIV-P2-188): platform rows the operators write, filled into the reply box and never sent by
// themselves. No workspace, no author and no personal data (tenancy.test.ts GLOBAL_TABLES).
export const savedAnswer = support.table(
  'saved_answer',
  {
    id: uuid().primaryKey(),
    title: text().notNull(),
    body: text().notNull(),
    createdAt: timestamp('created_at', tz).notNull(),
    updatedAt: timestamp('updated_at', tz).notNull(),
  },
  (t) => [
    check('saved_answer_title_check', sql`char_length(${t.title}) between 1 and 100`),
    check('saved_answer_body_check', sql`char_length(${t.body}) between 1 and 5000`),
  ],
);

// A known problem (AIV-P2-189): a platform row the operators write and every member reads. No workspace, no author and
// no personal data (tenancy.test.ts GLOBAL_TABLES).
export const problem = support.table(
  'problem',
  {
    id: uuid().primaryKey(),
    title: text().notNull(),
    body: text().notNull(),
    subject: text({ enum: SUBJECTS }).notNull(),
    status: text({ enum: PROBLEM_STATUSES }).notNull().default('open'),
    startedAt: timestamp('started_at', tz).notNull(),
    fixedAt: timestamp('fixed_at', tz),
  },
  (t) => [
    check('problem_title_check', sql`char_length(${t.title}) between 1 and 100`),
    check('problem_body_check', sql`char_length(${t.body}) between 1 and 500`),
    check('problem_subject_check', sql`${t.subject} in (${oneOf(SUBJECTS)})`),
    check('problem_status_check', sql`${t.status} in (${oneOf(PROBLEM_STATUSES)})`),
    check('problem_fixed_check', sql`(${t.status} = 'fixed') = (${t.fixedAt} is not null)`),
  ],
);

// Who waits to hear that a problem is fixed: one row per member and problem, deleted when they are told.
export const problemFollower = support
  .table(
    'problem_follower',
    {
      workspaceId: uuid('workspace_id').notNull(),
      problemId: uuid('problem_id').notNull(),
      userId: uuid('user_id').notNull(),
      createdAt: timestamp('created_at', tz).notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.workspaceId, t.problemId, t.userId] }),
      tenantPolicy('problem_follower_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

// Which workspaces still have followers to tell: two opaque ids, so the console reaches them without reading across
// workspaces (tenancy.test.ts GLOBAL_TABLES). Written and deleted with its followers.
export const problemFollowerIndex = support.table(
  'problem_follower_index',
  { problemId: uuid('problem_id').notNull(), workspaceId: uuid('workspace_id').notNull() },
  (t) => [primaryKey({ columns: [t.problemId, t.workspaceId] })],
);
