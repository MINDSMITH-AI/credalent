import type { Tx } from '@credalent/db/client';
import { and, asc, eq, gt, lte, sql } from 'drizzle-orm';
import type { JoinStore } from '../application/join.ts';
import { joinDomain, joinRequest } from './schema.ts';

const requestsOf = (workspaceId: string) => eq(joinRequest.workspaceId, workspaceId);
const open = eq(joinRequest.status, 'open');

/** Asking to join (AIV-P2-218) over a workspace-scoped transaction: the filter here, row-level security behind it. */
export function joinStore(tx: Tx): JoinStore {
  return {
    async readJoinDomain(workspaceId, hold = false) {
      const query = tx
        .select({ domain: joinDomain.domain })
        .from(joinDomain)
        .where(eq(joinDomain.workspaceId, workspaceId));
      const [row] = await (hold ? query.for('share') : query);
      return row?.domain ?? null;
    },
    async insertJoinDomain(workspaceId, domain, by) {
      const rows = await tx
        .insert(joinDomain)
        .values({ workspaceId, domain, turnedOnBy: by })
        .onConflictDoNothing({ target: joinDomain.workspaceId })
        .returning({ workspaceId: joinDomain.workspaceId });
      return rows.length > 0;
    },
    async deleteJoinDomain(workspaceId) {
      const rows = await tx
        .delete(joinDomain)
        .where(eq(joinDomain.workspaceId, workspaceId))
        .returning({ workspaceId: joinDomain.workspaceId });
      return rows.length > 0;
    },
    listJoinRequests: (workspaceId, now, userId) =>
      tx
        .select({
          id: joinRequest.id,
          userId: joinRequest.userId,
          askedAt: joinRequest.askedAt,
          expiresAt: joinRequest.expiresAt,
        })
        .from(joinRequest)
        .where(
          and(
            requestsOf(workspaceId),
            open,
            gt(joinRequest.expiresAt, now),
            userId ? eq(joinRequest.userId, userId) : undefined,
          ),
        )
        .orderBy(asc(joinRequest.askedAt), asc(joinRequest.id)),
    async insertJoinRequest(workspaceId, { id, userId, askedAt, expiresAt }) {
      // One statement, so of two asked at once the second finds the first; a lapsed one takes the new dates.
      const [row] = await tx
        .insert(joinRequest)
        .values({ id, workspaceId, userId, askedAt, expiresAt })
        .onConflictDoUpdate({
          target: [joinRequest.workspaceId, joinRequest.userId],
          targetWhere: sql`status = 'open'`,
          set: { askedAt, expiresAt },
          setWhere: lte(joinRequest.expiresAt, askedAt),
        })
        .returning({ id: joinRequest.id });
      return row?.id ?? null;
    },
    async answerJoinRequest(workspaceId, requestId, { status, by, at }) {
      const [row] = await tx
        .update(joinRequest)
        .set({ status, answeredBy: by, answeredAt: at })
        .where(and(requestsOf(workspaceId), eq(joinRequest.id, requestId), open, gt(joinRequest.expiresAt, at)))
        .returning({ userId: joinRequest.userId });
      return row?.userId ?? null;
    },
    endJoinRequests: (workspaceId, by, at, userId) =>
      tx
        .update(joinRequest)
        .set({ status: 'ended', answeredBy: by, answeredAt: at })
        .where(
          and(
            requestsOf(workspaceId),
            open,
            gt(joinRequest.expiresAt, at),
            userId ? eq(joinRequest.userId, userId) : undefined,
          ),
        )
        .returning({ id: joinRequest.id, userId: joinRequest.userId }),
  };
}

/**
 * The ids of the workspaces that turned asking on for `domain`, read in `tx`, a transaction of its own (composition.ts
 * opens it). The named cross-workspace read (ADR-005 point 4) through join_domain_own_read: the caller passes the domain
 * of the signed-in person's own verified email. Only this function sets `app.join_domain`, which the database refuses
 * while a workspace is open (throws), and it clears it after the read, as `listOwnMemberships` does.
 */
export async function workspacesOpenTo(tx: Tx, domain: string): Promise<string[]> {
  const opened = await tx.execute(
    sql`select set_config('app.join_domain', ${domain}, true) where coalesce(current_setting('app.workspace_id', true), '') = ''`,
  );
  if (opened.length === 0) throw new Error('workspacesOpenTo needs a transaction with no workspace open');
  const rows = await tx
    .select({ workspaceId: joinDomain.workspaceId })
    .from(joinDomain)
    .where(eq(joinDomain.domain, domain))
    .orderBy(asc(joinDomain.turnedOnAt), asc(joinDomain.workspaceId));
  await tx.execute(sql`select set_config('app.join_domain', '', true)`);
  return rows.map((row) => row.workspaceId);
}
