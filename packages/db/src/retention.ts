import { and, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { pgSchema } from 'drizzle-orm/pg-core';
import type { Tx } from './client.ts';
import { INBOX_KEEP_DAYS, inboxTable, OUTBOX_KEEP_DAYS, outboxTable } from './outbox.ts';

// Retention and the parked list (AIV-P1-425), as the app role inside one workspace's transaction: its row-level
// security keeps each to that workspace, and the outbox's own policies to the rows each may touch.

/** Every workspace-scoped outbox: what the daily pruning and the operator's parked list look at. */
export const WORKSPACE_OUTBOXES = [
  'candidates',
  'jobs',
  'intake',
  'evidence',
  'notifications',
  'interviews',
  'decisions',
  'files',
  'workspaces',
] as const;

const before = (at: Date, days: number) => new Date(at.getTime() - days * 24 * 60 * 60_000);

/** Deletes the workspace's long-sent outbox rows and old inbox rows; unsent and parked rows always stay. */
export async function pruneMessages(
  tx: Tx,
  schemas: { outboxes: readonly string[]; inboxes: readonly string[] },
  now: Date,
): Promise<{ outbox: number; inbox: number }> {
  let outbox = 0;
  let inbox = 0;
  for (const name of schemas.outboxes) {
    const table = outboxTable(pgSchema(name));
    const gone = await tx
      .delete(table)
      .where(
        and(
          lt(table.sentAt, before(now, OUTBOX_KEEP_DAYS)),
          sql`${table.dedupeKey} not like 'mapping:method:%' and ${table.dedupeKey} not like 'repository-reread:%'`,
        ),
      )
      .returning({ id: table.id });
    outbox += gone.length;
  }
  for (const name of schemas.inboxes) {
    const table = inboxTable(pgSchema(name));
    const gone = await tx
      .delete(table)
      .where(lt(table.handledAt, before(now, INBOX_KEEP_DAYS)))
      .returning({ id: table.messageId });
    inbox += gone.length;
  }
  return { outbox, inbox };
}

export type ParkedEvent = { schema: string; id: string; type: string; reason: string; occurredAt: Date };

/** The workspace's parked events: ids, type and reason only, never a payload. */
export async function listParked(tx: Tx, schemas: readonly string[]): Promise<ParkedEvent[]> {
  const found: ParkedEvent[] = [];
  for (const schema of schemas) {
    const table = outboxTable(pgSchema(schema));
    const rows = await tx
      .select({ id: table.id, type: table.type, reason: table.parkedReason, occurredAt: table.occurredAt })
      .from(table)
      .where(isNotNull(table.parkedReason));
    found.push(...rows.map((r) => ({ ...r, reason: r.reason ?? '', schema })));
  }
  return found;
}

/** Sends a parked event again from its first attempt; false when it is not parked (someone else requeued it). */
export async function requeueParked(tx: Tx, schema: string, id: string, now: Date): Promise<boolean> {
  const table = outboxTable(pgSchema(schema));
  const done = await tx
    .update(table)
    .set({ parkedReason: null, attempts: 0, nextAttemptAt: now })
    .where(and(eq(table.id, id), isNotNull(table.parkedReason)))
    .returning({ id: table.id });
  return done.length === 1;
}
