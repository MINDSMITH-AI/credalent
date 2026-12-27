import { log, meter } from '@credalent/observability';
import { context, propagation, ROOT_CONTEXT, SpanStatusCode, trace } from '@opentelemetry/api';
import { and, asc, eq, inArray, isNull, lte, notInArray, sql } from 'drizzle-orm';
import { pgSchema } from 'drizzle-orm/pg-core';
import type { Db, Tx } from './client.ts';
import { errorCode } from './errorCode.ts';
import { outboxTable, type Envelope } from './outbox.ts';
import { WORKSPACE_OUTBOXES } from './retention.ts';

export type RelayPorts = {
  /** Signed in as aivera_relay (RELAY_ROLE): it reads every workspace's outbox rows and nothing else. */
  db: Db;
  /** The module schemas that have an outbox table. */
  schemas: string[];
  /** The Service Bus queue for an event type; undefined leaves the event unsent and retried, so a mapping can follow. */
  queueFor(type: string): string | undefined;
  /** Sends with `messageId = envelope.id`; throws when it was not accepted. */
  send(queue: string, envelope: Envelope): Promise<void>;
  /** The injected clock (AGENTS.md 3.9). */
  now(): Date;
  batchSize?: number;
  /** Types with no queue on purpose here (a feature that is off): never parked, and no part of the oldest-unsent age. */
  waits?: ReadonlySet<string>;
  /** Shutdown: no new schema is claimed once it is aborted. */
  signal?: AbortSignal;
};

/** Delay before attempt `attempts + 1`: 1 s, 2 s, 4 s… capped at 5 minutes. */
export const backoffMs = (attempts: number) => Math.min(1000 * 2 ** (attempts - 1), 300_000);

/** Failed sends after which a row no retry would change is parked (AIV-P1-425). */
export const MAX_SEND_ATTEMPTS = 10;

// The latest pass's reading of each schema, for the gauges.
export const outboxReadings = { oldest: new Map<string, number>(), parked: new Map<string, number>() };
for (const [name, unit, description, values] of [
  [
    'credalent.outbox.oldest_unsent_age',
    's',
    'Age of the oldest event due and not sent, per schema',
    outboxReadings.oldest,
  ],
  ['credalent.outbox.parked', '{row}', 'Events the relay stopped trying to send, per schema', outboxReadings.parked],
] as const)
  meter
    .createObservableGauge(name, { unit, description })
    .addCallback((result) => values.forEach((value, schema) => result.observe(value, { 'outbox.schema': schema })));

const lag = meter.createHistogram('credalent.outbox.lag', {
  unit: 'ms',
  description: 'Time from an event being written to the outbox to Service Bus accepting it',
});

/**
 * One relay pass over every outbox: claims due unsent rows with FOR UPDATE SKIP LOCKED, so replicas never claim the
 * same row, sends each, and marks it sent or schedules a retry with back-off, in the claiming transaction. A crash
 * after a send and before the commit sends again with the same message id (Service Bus duplicate detection or the
 * consumer's inbox, AIV-P0-015, drops it). After `MAX_SEND_ATTEMPTS`, a row that no queue takes, or that Service Bus
 * refuses in a way it says no retry changes (`retryable: false`), is parked with its reason; any other error never parks.
 */
export function createRelay({ db, schemas, queueFor, send, now, batchSize = 50, signal, waits }: RelayPorts) {
  const outboxes = schemas.map((schema) => ({ schema, table: outboxTable(pgSchema(schema)) }));
  const tracer = trace.getTracer('credalent');
  const requeuable = new Set<string>(WORKSPACE_OUTBOXES);

  async function measure(tx: Tx, schema: string, table: (typeof outboxes)[number]['table']) {
    const at = now();
    // A delayed send (`notBefore`) is aged from when it was due, not from when it was written.
    const due = sql<
      string | null
    >`min(case when ${table.attempts} = 0 then ${table.nextAttemptAt} else ${table.occurredAt} end)
      filter (where ${table.parkedReason} is null and (${table.attempts} > 0 or ${lte(table.nextAttemptAt, at)}))`;
    const [row] = await tx
      .select({ due, parked: sql<number>`count(*) filter (where ${table.parkedReason} is not null)::int` })
      .from(table)
      .where(and(isNull(table.sentAt), waits?.size ? notInArray(table.type, [...waits]) : undefined));
    outboxReadings.oldest.set(schema, row?.due ? Math.max(0, (at.getTime() - new Date(row.due).getTime()) / 1000) : 0);
    outboxReadings.parked.set(schema, row?.parked ?? 0);
  }

  return async function relayOnce(): Promise<{ sent: number; failed: number }> {
    let sent = 0;
    let failed = 0;
    for (const { schema, table } of outboxes) {
      if (signal?.aborted) break;
      await db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(table)
          .where(and(isNull(table.sentAt), isNull(table.parkedReason), lte(table.nextAttemptAt, now())))
          .orderBy(asc(table.nextAttemptAt))
          .limit(batchSize)
          .for('update', { skipLocked: true });
        for (const [i, row] of rows.entries()) {
          const envelope: Envelope = {
            id: row.id,
            type: row.type,
            workspaceId: row.workspaceId,
            occurredAt: row.occurredAt.toISOString(),
            payload: row.payload,
            correlationId: row.correlationId,
          };
          const queue = queueFor(row.type);
          let permanent = false;
          const parent = propagation.extract(ROOT_CONTEXT, { traceparent: row.correlationId ?? undefined });
          const ok = await context.with(parent, () =>
            tracer.startActiveSpan(`outbox.relay ${row.type}`, async (span) => {
              // Ids only: telemetry redacts every key not on its allowlist (packages/observability/src/redact.ts).
              span.setAttributes({ 'outbox.event_id': row.id, 'workspace.id': row.workspaceId });
              try {
                if (!queue) throw new Error(`No queue mapped for event type ${row.type}`);
                await send(queue, envelope);
                return true;
              } catch (error) {
                span.setStatus({ code: SpanStatusCode.ERROR });
                // Only an error that says so: an identity or abort error carries no `retryable` and passes.
                permanent = typeof error === 'object' && !!error && 'retryable' in error && error.retryable === false;
                // A refused send is logged once per change by the worker's bus (apps/backend/worker/src/outboxBus.ts); an unmapped
                // type never reaches a send, so it is logged here. Code only: the message can carry values (AGENTS.md 1.2).
                if (!queue)
                  log.warn({ code: errorCode(error), 'outbox.event_id': row.id }, 'outbox event has no queue');
                return false;
              } finally {
                span.end();
              }
            }),
          );
          const at = now();
          if (ok) {
            sent++;
            await tx.update(table).set({ sentAt: at }).where(eq(table.id, row.id));
            lag.record(at.getTime() - row.occurredAt.getTime(), { 'outbox.schema': schema });
            continue;
          }
          failed++;
          const attempts = row.attempts + 1;
          const retryAt = new Date(at.getTime() + backoffMs(attempts));
          // Only an outbox the operator can requeue from parks; the age gauge still covers the account outboxes.
          const park =
            attempts >= MAX_SEND_ATTEMPTS && (!queue || permanent) && !waits?.has(row.type) && requeuable.has(schema);
          const parkedReason = !park ? null : queue ? 'send refused' : 'no queue for event type';
          await tx.update(table).set({ attempts, nextAttemptAt: retryAt, parkedReason }).where(eq(table.id, row.id));
          if (park) log.error({ code: 'outbox_parked', 'outbox.event_id': row.id }, 'outbox event parked');
          // Service Bus refused a send: stop here, so an outage costs one timeout per pass and the transaction stays
          // short; the rest of the batch waits as long, unattempted. An unmapped type fails alone and the pass goes on.
          if (queue) {
            const rest = rows.slice(i + 1).map((r) => r.id);
            if (rest.length > 0) await tx.update(table).set({ nextAttemptAt: retryAt }).where(inArray(table.id, rest));
            break;
          }
        }
        await measure(tx, schema, table);
      });
    }
    return { sent, failed };
  };
}
