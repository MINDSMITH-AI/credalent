import type { Tx } from '@credalent/db';
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { NotificationStore } from '../application/inbox.ts';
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

/** The notifications table over a workspace-scoped transaction: the `workspace_id` filter and RLS both apply. */
export function notificationStore(tx: Tx): NotificationStore {
  const waiting = and(inArray(n.kind, ['needs_you', 'act_now']), isNull(n.closedAt));
  return {
    async add(row) {
      await tx
        .insert(n)
        .values(row)
        .onConflictDoUpdate({
          target: [n.workspaceId, n.userId, n.groupKey],
          targetWhere: sql`${n.clearedAt} is null and ${n.closedAt} is null`,
          set: {
            count: sql`${n.count} + excluded.count`,
            kind: sql`excluded.kind`,
            // An id stays only while every event in the row agrees on it.
            candidateId: sql`case when ${n.candidateId} = excluded.candidate_id then ${n.candidateId} end`,
            refId: sql`case when ${n.refId} = excluded.ref_id then ${n.refId} end`,
            updatedAt: sql`excluded.updated_at`,
            // Something new in it: it is new again.
            seenAt: null,
          },
        });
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
      const rows = await tx.selectDistinct({ jobId: n.jobId }).from(n).where(mine(workspaceId, userId));
      return rows.flatMap((r) => r.jobId ?? []);
    },
    openRows: (scope) =>
      tx
        .select()
        .from(n)
        .where(and(visible(scope), isNull(n.closedAt))),
    async close(workspaceId, ids, at) {
      await tx
        .update(n)
        .set({ closedAt: at })
        .where(and(eq(n.workspaceId, workspaceId), inArray(n.id, ids)));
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
    async countWaiting(scope) {
      const [row] = await tx
        .select({ total: count() })
        .from(n)
        .where(and(visible(scope), waiting));
      return row?.total ?? 0;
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
      const [other] = await tx
        .update(n)
        .set({ count: sql`${n.count} + ${row.count}` })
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
