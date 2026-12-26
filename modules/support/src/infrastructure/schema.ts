import { tenantPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { MESSAGE_KINDS, RATINGS, STATUSES, STUCK, SUBJECTS, type Context } from '../domain/request.ts';

export const support = pgSchema('support');
/** The public numbers, "CR-nnnn": a sequence, so two requests made at once never share one. */
export const requestNumbers = support.sequence('request_number', { startWith: 1000 });

const tz = { withTimezone: true } as const;
const oneOf = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

export const request = support
  .table(
    'request',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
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
    },
    (t) => [
      uniqueIndex('request_number_key').on(t.number),
      uniqueIndex('request_key_key').on(t.workspaceId, t.askerUserId, t.requestKey),
      index('request_asker_idx').on(t.workspaceId, t.askerUserId, t.updatedAt),
      check('request_subject_check', sql`${t.subject} in (${oneOf(SUBJECTS)})`),
      check('request_stuck_check', sql`${t.stuck} in (${oneOf(STUCK)})`),
      check('request_status_check', sql`${t.status} in (${oneOf(STATUSES)})`),
      check('request_rating_check', sql`${t.rating} in (${oneOf(RATINGS)})`),
      check('request_closed_check', sql`(${t.status} = 'closed') = (${t.closedAt} is not null)`),
      check('request_fixed_check', sql`(${t.status} = 'fixed') = (${t.fixedAt} is not null)`),
      check('request_removed_check', sql`(${t.title} is null) = (${t.body} is null)`),
      tenantPolicy('request_tenant_isolation', t.workspaceId),
    ],
  )
  .enableRLS();

export const message = support
  .table(
    'message',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      requestId: uuid('request_id')
        .notNull()
        .references(() => request.id, { onDelete: 'cascade' }),
      kind: text({ enum: MESSAGE_KINDS }).notNull(),
      authorUserId: uuid('author_user_id').notNull(),
      key: uuid().notNull(),
      // Null once removed: it reads "Removed".
      body: text(),
      createdAt: timestamp('created_at', tz).notNull(),
      removedAt: timestamp('removed_at', tz),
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

// The platform index (ADR-028 point 3): no workspace policy, so the console can order every workspace's requests. Opaque
// ids, enums, a count and times only, never anything somebody typed (tenancy.test.ts GLOBAL_TABLES). Written in the same
// transaction as every change of its request.
export const requestIndex = support.table(
  'request_index',
  {
    requestId: uuid('request_id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    status: text({ enum: STATUSES }).notNull(),
    waiting: boolean().notNull(),
    assigneeUserId: uuid('assignee_user_id'),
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
