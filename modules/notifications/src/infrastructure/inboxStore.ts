import type { Tx } from '@credalent/db';
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { NotificationRow, NotificationStore } from '../application/inbox.ts';
import { RESTARTS_WHEN_SEEN } from '../domain/inbox.ts';
import { notification as n } from './schema.ts';

const open = and(isNull(n.clearedAt), isNull(n.closedAt));
// SAFETY: mutation check: dropped the userId condition -> "a crafted write to another member's row ..." failed
const mine = (workspaceId: string, userId: string) => and(eq(n.workspaceId, workspaceId), eq(n.userId, userId));

// SAFETY: mutation check: removed the `or(job ...)` condition -> "Huda has nothing about another job ..." failed
const visible = ({ workspaceId, userId, subjects, jobIds }: Parameters<NotificationStore['page']>[0]) =>
  and(
    mine(workspaceId, userId),
    inArray(n.subject, subjects),
    or(isNull(n.jobId), jobIds.length ? inArray(n.jobId, [...jobIds]) : undefined),
    isNull(n.clearedAt),
  );

// The same words as the partial unique index, so it is the conflict's arbiter.
const openGroup = sql`${n.clearedAt} is null and ${n.closedAt} is null`;
// Still open and nothing new since it was read, without holding a lock over the reads between. PostgreSQL keeps
// microseconds and a Date milliseconds, so the stored value is cut to what was read.
const unchanged = (row: NotificationRow) =>
  and(eq(n.id, row.id), open, sql`date_trunc('milliseconds', ${n.updatedAt}) = ${row.updatedAt.toISOString()}`);

/** The notifications table over a workspace-scoped transaction: the `workspace_id` filter and RLS both apply. */
export function notificationStore(tx: Tx): NotificationStore {
  const waiting = and(inArray(n.kind, ['needs_you', 'act_now']), isNull(n.closedAt));
  return {
    async add(row) {
      // News already seen starts again with this event; anything else adds up.
      const fresh = sql`(${n.seenAt} is not null and ${inArray(n.subject, [...RESTARTS_WHEN_SEEN])})`;
      await tx
        .insert(n)
        .values(row)
        .onConflictDoUpdate({
          target: [n.workspaceId, n.userId, n.groupKey],
          targetWhere: openGroup,
          set: {
            count: sql`case when ${fresh} then excluded.count else ${n.count} + excluded.count end`,
            kind: sql`excluded.kind`,
            // An id stays only while every event the row counts agrees on it.
            candidateId: sql`case when ${fresh} or ${n.candidateId} = excluded.candidate_id then excluded.candidate_id end`,
            refId: sql`case when ${fresh} or ${n.refId} = excluded.ref_id then excluded.ref_id end`,
            updatedAt: sql`excluded.updated_at`,
            // Something new in it: it is new again.
            seenAt: null,
          },
        });
    },
    async addOnce(row) {
      const added = await tx
        .insert(n)
        .values(row)
        .onConflictDoNothing({ target: [n.workspaceId, n.userId, n.groupKey], where: openGroup })
        .returning({ id: n.id });
      return added.length > 0;
    },
    async hasGroup(workspaceId, userId, groupKey) {
      const [row] = await tx
        .select({ id: n.id })
        .from(n)
        .where(and(mine(workspaceId, userId), eq(n.groupKey, groupKey)))
        .limit(1);
      return !!row;
    },
    async jobIds(workspaceId, userId) {
      const rows = await tx
        .selectDistinct({ jobId: n.jobId })
        .from(n)
        .where(and(mine(workspaceId, userId), isNull(n.clearedAt)));
      return rows.flatMap((r) => r.jobId ?? []);
    },
    openWaiting: (workspaceId, userId, subjects) =>
      tx
        .select()
        .from(n)
        .where(and(mine(workspaceId, userId), inArray(n.subject, subjects), waiting, open)),
    async close(workspaceId, rows, at) {
      const closed = await tx
        .update(n)
        .set({ closedAt: at })
        .where(and(eq(n.workspaceId, workspaceId), or(...rows.map(unchanged))))
        .returning({ id: n.id });
      return closed.length;
    },
    async setCount(workspaceId, row, left) {
      await tx
        .update(n)
        .set({ count: left })
        .where(and(eq(n.workspaceId, workspaceId), unchanged(row)));
    },
    async page(scope, tab, offset, limit) {
      const where = and(
        visible(scope),
        tab === 'needs_you' ? waiting : tab === 'good_to_know' ? eq(n.kind, 'good_to_know') : undefined,
      );
      const [total] = await tx.select({ total: count() }).from(n).where(where);
      const rows = await tx
        .select()
        .from(n)
        .where(where)
        .orderBy(desc(n.updatedAt), desc(n.id))
        .offset(offset)
        .limit(limit);
      return { rows, total: total?.total ?? 0 };
    },
    async find(workspaceId, userId, id) {
      const [row] = await tx
        .select()
        .from(n)
        .where(and(mine(workspaceId, userId), eq(n.id, id)))
        .for('update');
      return row ?? null;
    },
    async markSeen(scope, at, id) {
      await tx
        .update(n)
        .set({ seenAt: at })
        .where(and(visible(scope), isNull(n.seenAt), id ? eq(n.id, id) : undefined));
    },
    async setCleared(workspaceId, id, at) {
      await tx
        .update(n)
        .set({ clearedAt: at })
        .where(and(eq(n.workspaceId, workspaceId), eq(n.id, id)));
    },
    async mergeIntoOpen(row) {
      // Seen news is not counted again, as a new event would not have counted it (`add`).
      const counted = !(row.seenAt && RESTARTS_WHEN_SEEN.includes(row.subject));
      const [other] = await tx
        .update(n)
        .set(
          counted
            ? {
                count: sql`${n.count} + ${row.count}`,
                candidateId: sql`case when ${n.candidateId} = ${row.candidateId} then ${n.candidateId} end`,
                refId: sql`case when ${n.refId} = ${row.refId} then ${n.refId} end`,
              }
            : { count: sql`${n.count}` },
        )
        .where(and(mine(row.workspaceId, row.userId), eq(n.groupKey, row.groupKey), ne(n.id, row.id), open))
        .returning({ id: n.id });
      if (other)
        await tx.delete(n).where(and(eq(n.workspaceId, row.workspaceId), eq(n.id, row.id), isNotNull(n.clearedAt)));
      return !!other;
    },
    async purge(workspaceId, before) {
      const gone = await tx
        .delete(n)
        .where(and(eq(n.workspaceId, workspaceId), lt(n.updatedAt, before)))
        .returning({ id: n.id });
      return gone.length;
    },
  };
}
