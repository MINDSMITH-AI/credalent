import type { Tx } from '@credalent/db/client';
import { and, count, eq, gte, isNull } from 'drizzle-orm';
import type { OutlookConnectionStore } from '../application/outlook.ts';
import type { OutlookLinkStore } from '../application/outlookImport.ts';
import { channelArrival, outlookConnection, outlookLink } from './schema.ts';

const own = (workspaceId: string, userId: string) =>
  and(eq(outlookConnection.workspaceId, workspaceId), eq(outlookConnection.userId, userId));

/** Outlook connections: the `workspace_id` filter beside the table's row-level security (ADR-005). */
export function outlookConnectionStore(tx: Tx): OutlookConnectionStore {
  return {
    async find(workspaceId, userId) {
      const [row] = await tx.select().from(outlookConnection).where(own(workspaceId, userId));
      return row ?? null;
    },
    async save(connection) {
      await tx
        .insert(outlookConnection)
        .values(connection)
        .onConflictDoUpdate({ target: [outlookConnection.workspaceId, outlookConnection.userId], set: connection });
    },
    async renew(workspaceId, userId, from, to) {
      await tx
        .update(outlookConnection)
        .set({ sealedRefreshToken: to })
        .where(and(own(workspaceId, userId), eq(outlookConnection.sealedRefreshToken, from)));
    },
    async remove(workspaceId, userId) {
      const removed = await tx
        .delete(outlookConnection)
        .where(own(workspaceId, userId))
        .returning({ userId: outlookConnection.userId });
      return removed.length > 0;
    },
  };
}

const onJob = (workspaceId: string, jobId: string) =>
  and(eq(outlookLink.workspaceId, workspaceId), eq(outlookLink.jobId, jobId));

/** Linked folders, with the same two layers of isolation. */
export function outlookLinkStore(tx: Tx): OutlookLinkStore {
  return {
    async find(workspaceId, jobId) {
      const [row] = await tx.select().from(outlookLink).where(onJob(workspaceId, jobId));
      return row ?? null;
    },
    async insert(link) {
      await tx.insert(outlookLink).values(link);
    },
    async advance(link, change) {
      const moved = await tx
        .update(outlookLink)
        .set(change)
        .where(
          and(
            onJob(link.workspaceId, link.jobId),
            eq(outlookLink.userId, link.userId),
            eq(outlookLink.folderId, link.folderId),
            link.cursor === null ? isNull(outlookLink.cursor) : eq(outlookLink.cursor, link.cursor),
          ),
        )
        .returning({ jobId: outlookLink.jobId });
      return moved.length > 0;
    },
    async saveSubscription(link, made) {
      const saved = await tx
        .update(outlookLink)
        .set(made)
        .where(
          and(
            onJob(link.workspaceId, link.jobId),
            eq(outlookLink.userId, link.userId),
            eq(outlookLink.folderId, link.folderId),
            link.subscriptionId === null
              ? isNull(outlookLink.subscriptionId)
              : eq(outlookLink.subscriptionId, link.subscriptionId),
          ),
        )
        .returning({ jobId: outlookLink.jobId });
      return saved.length > 0;
    },
    async remove(workspaceId, jobId) {
      await tx.delete(outlookLink).where(onJob(workspaceId, jobId));
    },
    async arrived(workspaceId, jobId, since) {
      const rows = await tx
        .select({ status: channelArrival.status, n: count() })
        .from(channelArrival)
        .where(
          and(
            eq(channelArrival.workspaceId, workspaceId),
            eq(channelArrival.jobId, jobId),
            eq(channelArrival.channel, 'outlook'),
            gte(channelArrival.receivedAt, since),
          ),
        )
        .groupBy(channelArrival.status);
      const of = (status: string) => rows.find((r) => r.status === status)?.n ?? 0;
      return { added: of('filed'), listed: of('review') };
    },
  };
}

/** The member's linked folders, deleted: their job and subscription ids. */
export async function removeOutlookLinksOf(tx: Tx, workspaceId: string, userId: string) {
  const removed = await tx
    .delete(outlookLink)
    .where(and(eq(outlookLink.workspaceId, workspaceId), eq(outlookLink.userId, userId)))
    .returning({ jobId: outlookLink.jobId, subscriptionId: outlookLink.subscriptionId });
  return removed;
}

export async function outlookLinkedJobs(tx: Tx, workspaceId: string) {
  const rows = await tx
    .select({ jobId: outlookLink.jobId })
    .from(outlookLink)
    .where(eq(outlookLink.workspaceId, workspaceId));
  return rows.map((r) => r.jobId);
}

/**
 * Forgets the member's subscriptions, so each folder gets a new one: their job ids and the old subscription ids. The
 * expiry becomes `now`, not null: a new one Microsoft refuses then reads as lapsed, and the job says so.
 */
export async function forgetOutlookSubscriptions(tx: Tx, workspaceId: string, userId: string, now: Date) {
  const theirs = and(eq(outlookLink.workspaceId, workspaceId), eq(outlookLink.userId, userId));
  const found = await tx
    .select({ jobId: outlookLink.jobId, subscriptionId: outlookLink.subscriptionId })
    .from(outlookLink)
    .where(theirs);
  await tx.update(outlookLink).set({ subscriptionId: null, subscriptionExpiresAt: now }).where(theirs);
  return found;
}
