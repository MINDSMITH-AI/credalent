import { context, propagation } from '@opentelemetry/api';
import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgPolicy,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
  type PgSchema,
} from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { Tx } from './client.ts';
import { candidateAccountPolicy, tenantPolicy } from './tenantPolicy.ts';
import { uuidv7 } from './uuidv7.ts';

/** What travels to Service Bus as the message body; `id` is also the message id (AIV-P0-014). */
export type Envelope = {
  id: string;
  type: string;
  workspaceId: string;
  occurredAt: string;
  /** Opaque ids only, already validated against the publishing module's event schema. */
  payload: unknown;
  /** The W3C `traceparent` of the span active at enqueue, or null with tracing off (docs/02-architecture/modules.md). */
  correlationId: string | null;
};

/** The envelope as a consumer receives it: parsed before any handler runs (AGENTS.md 3.7). */
export const envelopeSchema = z.strictObject({
  id: z.uuid(),
  type: z.string().min(1),
  workspaceId: z.uuid(),
  occurredAt: z.iso.datetime(),
  payload: z.unknown(),
  correlationId: z.string().nullable(),
});

/**
 * A versioned event in a module's contracts. Use `z.strictObject` of opaque ids, so a field the schema does not name
 * (an email, a name) is refused rather than stripped (AGENTS.md 1.2, 3.1).
 */
export type EventDefinition<P> = { type: string; payload: z.ZodType<P> };

/** The database role the outbox relay signs in as (packages/db/sql/roles.sql, infra/sql/bootstrap-roles.sql). */
const RELAY_ROLE = 'aivera_relay';

const tz = { withTimezone: true } as const;

const outboxColumns = {
  id: uuid().primaryKey(),
  workspaceId: uuid('workspace_id').notNull(),
  type: text().notNull(),
  payload: jsonb().notNull(),
  correlationId: text('correlation_id'),
  dedupeKey: text('dedupe_key').notNull(),
  occurredAt: timestamp('occurred_at', tz).notNull(),
  attempts: integer().notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at', tz).notNull(),
  sentAt: timestamp('sent_at', tz),
  /** Why the relay stopped trying (AIV-P1-425): the row waits for an operator to requeue it. */
  parkedReason: text('parked_reason'),
};

/**
 * How long a sent row is kept. Its dedupe key goes with it, so the keys a sweep consults again for ever stay: the
 * mapping re-map's and the repository re-read's (modules/evidence).
 */
export const OUTBOX_KEEP_DAYS = 14;
/** Longer than a queue's 14-day time to live, so a message still alive always finds its inbox row. */
export const INBOX_KEEP_DAYS = 30;

/** What every outbox has besides its isolation policy: dedupe, the unsent index and the relay's two policies. */
const outboxExtras = (t: {
  workspaceId: AnyPgColumn;
  dedupeKey: AnyPgColumn;
  nextAttemptAt: AnyPgColumn;
  sentAt: AnyPgColumn;
  parkedReason: AnyPgColumn;
}) => [
  // A retried request enqueues the same event once.
  unique('outbox_workspace_dedupe_key').on(t.workspaceId, t.dedupeKey),
  index('outbox_unsent_idx')
    .on(t.nextAttemptAt)
    .where(sql`${t.sentAt} is null`),
  pgPolicy('outbox_relay_read', { for: 'select', to: RELAY_ROLE, using: sql`true` }),
  pgPolicy('outbox_relay_mark', { for: 'update', to: RELAY_ROLE, using: sql`true`, withCheck: sql`true` }),
];

/**
 * What the app role may do to a workspace outbox beyond writing it (AIV-P1-425), whatever its grants: requeue a row the
 * relay parked, and delete a row sent over `OUTBOX_KEEP_DAYS` ago. An unsent or parked row can never be deleted.
 */
const appRetention = (t: { sentAt: AnyPgColumn; parkedReason: AnyPgColumn; dedupeKey: AnyPgColumn }) => [
  pgPolicy('outbox_app_requeue', {
    as: 'restrictive',
    for: 'update',
    to: 'aivera_app',
    using: sql`${t.parkedReason} is not null`,
    withCheck: sql`true`,
  }),
  pgPolicy('outbox_app_retention', {
    as: 'restrictive',
    for: 'delete',
    to: 'aivera_app',
    using: sql`${t.sentAt} < now() - interval '14 days' and ${t.dedupeKey} not like 'mapping:method:%' and ${t.dedupeKey} not like 'repository-reread:%'`,
  }),
];

/**
 * The module's `<schema>.outbox` table. Export it from the module's `schema.ts` so Drizzle Kit generates it, then add
 * a custom migration (`drizzle-kit generate --custom`) with exactly this, for `<m>` the module's schema:
 *
 *   ALTER TABLE "<m>"."outbox" FORCE ROW LEVEL SECURITY;
 *   REVOKE UPDATE, TRUNCATE ON "<m>"."outbox" FROM aivera_app;
 *   GRANT UPDATE (attempts, next_attempt_at, parked_reason) ON "<m>"."outbox" TO aivera_app;
 *   GRANT USAGE ON SCHEMA "<m>" TO aivera_relay;
 *   GRANT SELECT, UPDATE (attempts, next_attempt_at, sent_at, parked_reason) ON "<m>"."outbox" TO aivera_relay;
 *
 * The app writes rows of its own workspace only (tenant policy). The relay reads every workspace's rows through its
 * own policies, and may change only the delivery columns; it has no grant on any other table (ADR-005 point 4).
 */
export function outboxTable(schema: PgSchema) {
  return schema
    .table('outbox', outboxColumns, (t) => [
      ...outboxExtras(t),
      ...appRetention(t),
      tenantPolicy('outbox_tenant_isolation', t.workspaceId),
    ])
    .enableRLS();
}

/**
 * The outbox of a module whose events are written in a candidate-account transaction (ADR-009), where
 * `app.workspace_id` is not set: the row carries `candidate_account_id`, defaulted from `app.candidate_account_id`, and
 * the account policy isolates it instead. `workspace_id` stays the envelope's workspace. Migration grants: as above, except
 * the relay's SELECT leaves out `candidate_account_id` and the app gets no UPDATE.
 * shortcut: rows are never pruned or listed for requeue, as no workspace job can see them; their volume is one per
 * consent or payment. Add a per-account pass when it is not.
 */
export function accountOutboxTable(schema: PgSchema) {
  return schema
    .table(
      'outbox',
      {
        ...outboxColumns,
        candidateAccountId: uuid('candidate_account_id')
          .notNull()
          .default(sql`nullif(current_setting('app.candidate_account_id', true), '')::uuid`),
      },
      (t) => [...outboxExtras(t), candidateAccountPolicy('outbox_account_isolation', t.candidateAccountId)],
    )
    .enableRLS();
}

export type OutboxTable = ReturnType<typeof outboxTable>;

/**
 * The consuming module's `<schema>.inbox` (AIV-P0-015): one row per handled message and consumer, written in the
 * handler's transaction, so a redelivered message is skipped. Export it from the module's `schema.ts`, generate the
 * migration, and add a custom migration with `ALTER TABLE "<m>"."inbox" FORCE ROW LEVEL SECURITY;`.
 * The worker deletes rows older than `INBOX_KEEP_DAYS` (retention.ts).
 */
export function inboxTable(schema: PgSchema) {
  return schema
    .table(
      'inbox',
      {
        consumer: text().notNull(),
        messageId: uuid('message_id').notNull(),
        workspaceId: uuid('workspace_id').notNull(),
        handledAt: timestamp('handled_at', tz).notNull(),
      },
      (t) => [
        primaryKey({ columns: [t.consumer, t.messageId] }),
        tenantPolicy('inbox_tenant_isolation', t.workspaceId),
      ],
    )
    .enableRLS();
}

export type InboxTable = ReturnType<typeof inboxTable>;

/** A new envelope for `event`, its payload validated and the active trace as its correlation id. */
export function newEnvelope<P>(
  event: EventDefinition<P>,
  input: { workspaceId: string; payload: P; occurredAt: Date },
): Envelope {
  const carrier: { traceparent?: string } = {};
  propagation.inject(context.active(), carrier);
  return {
    id: uuidv7(),
    type: event.type,
    workspaceId: input.workspaceId,
    occurredAt: input.occurredAt.toISOString(),
    payload: event.payload.parse(input.payload),
    correlationId: carrier.traceparent ?? null,
  };
}

/**
 * Writes the event to the module's outbox in the caller's transaction, so it commits or rolls back with the change.
 * Throws before writing when the payload fails the event's schema. The same `dedupeKey` in a workspace is written once.
 * With `notBefore`, the relay sends it no earlier (AIV-P1-268: a shortlist's email waits out its "Undo send").
 */
export async function enqueue<P>(
  tx: Tx,
  outbox: OutboxTable,
  event: EventDefinition<P>,
  input: { workspaceId: string; payload: P; dedupeKey: string; occurredAt: Date; notBefore?: Date },
): Promise<void> {
  await enqueueOnce(tx, outbox, event, input);
}

/** `enqueue`, resolving to whether a row was written: false for a `dedupeKey` already there (AIV-P1-744). */
export async function enqueueOnce<P>(
  tx: Tx,
  outbox: OutboxTable,
  event: EventDefinition<P>,
  input: { workspaceId: string; payload: P; dedupeKey: string; occurredAt: Date; notBefore?: Date },
): Promise<boolean> {
  const { id, type, payload, correlationId } = newEnvelope(event, input);
  const written = await tx
    .insert(outbox)
    .values({
      id,
      workspaceId: input.workspaceId,
      type,
      payload,
      correlationId,
      dedupeKey: input.dedupeKey,
      occurredAt: input.occurredAt,
      nextAttemptAt: input.notBefore ?? input.occurredAt,
    })
    .onConflictDoNothing({ target: [outbox.workspaceId, outbox.dedupeKey] });
  return written.count > 0;
}
