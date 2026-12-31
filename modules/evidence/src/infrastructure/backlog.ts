import type { Tx } from '@credalent/db/client';
import { and, countDistinct, eq, gte, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { BacklogCounts, BacklogWindow } from '../contracts/index.ts';
import { PARSE_GIVE_UP_MS } from '../domain/cv.ts';
import { WAITING } from '../domain/request.ts';
import {
  cvParse,
  documentRead,
  item,
  linkRead,
  mapping,
  mappingFailure,
  repositoryRead,
  request,
  source,
} from './schema.ts';

const n = sql<number>`count(*)::int`;

/**
 * One workspace's background work as numbers, for the operator console's System health (AIV-P5-023). Never an id, a name
 * or any text: the console may read no candidate data (ADR-012 point 7).
 * shortcut: the finished-read counts scan the workspace's items; index `item (workspace_id, created_at)` if it shows.
 */
export async function backlogCounts(tx: Tx, workspaceId: string, w: BacklogWindow): Promise<BacklogCounts> {
  // A pending parse past the limit reads as failed (AIV-P1-165), so it is not waiting.
  const stale = new Date(w.now.getTime() - PARSE_GIVE_UP_MS);
  const [cvs] = await tx
    .select({
      waiting: sql<number>`count(*) filter (where ${and(eq(cvParse.status, 'pending'), gte(cvParse.requestedAt, stale))})::int`,
      deferred: sql<number>`count(*) filter (where ${eq(cvParse.status, 'waiting')})::int`,
      read: sql<number>`count(*) filter (where ${and(inArray(cvParse.status, ['read', 'needs_name', 'parsed']), gte(cvParse.requestedAt, w.since))})::int`,
      failed: sql<number>`count(*) filter (where ${and(
        or(eq(cvParse.status, 'failed'), and(eq(cvParse.status, 'pending'), lt(cvParse.requestedAt, stale))),
        gte(cvParse.requestedAt, w.since),
      )})::int`,
    })
    .from(cvParse)
    .where(eq(cvParse.workspaceId, workspaceId));

  let checksWaiting = 0;
  for (const table of [repositoryRead, documentRead, linkRead]) {
    const [row] = await tx
      .select({ n })
      .from(table)
      .where(
        and(
          eq(table.workspaceId, workspaceId),
          eq(table.status, 'pending'),
          // A read the GitHub reader app could not do stays pending: it is not in a queue.
          table === repositoryRead ? eq(repositoryRead.readerAppUnavailable, false) : undefined,
        ),
      );
    checksWaiting += row?.n ?? 0;
  }

  // Document reads that ended, of the sources added in the window.
  // shortcut: a repository read has no failed state and a link read never ends 'failed' (an outbound fault reads as
  // 'not_reachable', an answer), so neither broken shows here. Give them one when that goes unnoticed.
  const [reads] = await tx
    .select({
      done: sql<number>`count(*) filter (where ${documentRead.status} not in ('pending', 'failed'))::int`,
      failed: sql<number>`count(*) filter (where ${documentRead.status} = 'failed')::int`,
    })
    .from(documentRead)
    .innerJoin(source, and(eq(source.workspaceId, documentRead.workspaceId), eq(source.id, documentRead.sourceId)))
    .where(and(eq(documentRead.workspaceId, workspaceId), gte(source.createdAt, w.since)));

  // Sources whose read ended with something to show in the last few minutes: the observed rate behind the estimate.
  const finished = async (kind: 'cv' | 'check') => {
    const readOf = (table: typeof repositoryRead | typeof documentRead | typeof linkRead) =>
      sql`exists (select 1 from ${table} r where r.workspace_id = ${workspaceId} and r.source_id = ${source.id} and r.status <> 'pending')`;
    const [row] = await tx
      .select({ n: countDistinct(item.sourceId) })
      .from(item)
      .innerJoin(source, and(eq(source.workspaceId, item.workspaceId), eq(source.id, item.sourceId)))
      .where(
        and(
          eq(item.workspaceId, workspaceId),
          gte(item.createdAt, w.recentSince),
          isNull(item.mappingId),
          kind === 'cv'
            ? eq(source.kind, 'cv')
            : and(ne(source.kind, 'cv'), or(readOf(repositoryRead), readOf(documentRead), readOf(linkRead))),
        ),
      );
    return row?.n ?? 0;
  };

  const [mapped] = await tx
    .select({ n })
    .from(mapping)
    .where(and(eq(mapping.workspaceId, workspaceId), gte(mapping.createdAt, w.since)));
  // `refused` and `budget` are not the service failing.
  const [unmapped] = await tx
    .select({ n })
    .from(mappingFailure)
    .where(
      and(
        eq(mappingFailure.workspaceId, workspaceId),
        eq(mappingFailure.reason, 'failed'),
        gte(mappingFailure.failedAt, w.since),
      ),
    );

  // A request's next reminder is a scheduled message, so it is worked out from the request, as the worker does.
  // shortcut: counted even where outbound email is off, so none of them goes there.
  const due = sql`${request.sentAt} + (${request.followUpsSent} + 1) * ${request.followUpAfterDays} * interval '1 day'`;
  const [reminders] = await tx
    .select({ n })
    .from(request)
    .where(
      and(
        eq(request.workspaceId, workspaceId),
        inArray(request.status, [...WAITING]),
        sql`${request.followUpsSent} < ${request.followUpMaxCount}`,
        isNull(request.deliveryFailedAt),
        sql`${due} >= ${w.dayStart.toISOString()}`,
        sql`${due} < ${w.dayEnd.toISOString()}`,
      ),
    );

  return {
    cvs: {
      waiting: cvs?.waiting ?? 0,
      deferred: cvs?.deferred ?? 0,
      done: cvs?.read ?? 0,
      failed: cvs?.failed ?? 0,
      recent: await finished('cv'),
    },
    checks: {
      reads: { done: reads?.done ?? 0, failed: reads?.failed ?? 0 },
      waiting: checksWaiting,
      done: mapped?.n ?? 0,
      failed: unmapped?.n ?? 0,
      recent: await finished('check'),
    },
    remindersToday: reminders?.n ?? 0,
  };
}
