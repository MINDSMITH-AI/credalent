import type { Tx } from '@credalent/db/client';
import { and, desc, eq, gte, lt, or, sql } from 'drizzle-orm';
import type { ChannelStore } from '../application/channels.ts';
import { channelArrival, channelSwitch } from './schema.ts';

const arrival = (workspaceId: string, id: string) =>
  and(eq(channelArrival.workspaceId, workspaceId), eq(channelArrival.id, id));

/** The channel store: the `workspace_id` filter beside the tables' row-level security (ADR-005). */
export function channelStore(tx: Tx): ChannelStore {
  return {
    async lockJob(workspaceId, jobId) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`intake.channel:${workspaceId}:${jobId}`}, 0))`,
      );
    },
    switches: (workspaceId, jobId) =>
      tx
        .select()
        .from(channelSwitch)
        .where(and(eq(channelSwitch.workspaceId, workspaceId), eq(channelSwitch.jobId, jobId))),
    async saveSwitch(row) {
      await tx
        .insert(channelSwitch)
        .values(row)
        .onConflictDoUpdate({
          target: [channelSwitch.workspaceId, channelSwitch.jobId, channelSwitch.channel],
          set: row,
        });
    },
    async findArrival(workspaceId, channel, externalId) {
      const [row] = await tx
        .select()
        .from(channelArrival)
        .where(
          and(
            eq(channelArrival.workspaceId, workspaceId),
            eq(channelArrival.channel, channel),
            eq(channelArrival.externalId, externalId),
          ),
        );
      return row ?? null;
    },
    async getArrival(workspaceId, arrivalId) {
      const [row] = await tx.select().from(channelArrival).where(arrival(workspaceId, arrivalId));
      return row ?? null;
    },
    arrivalsOfFile: (workspaceId, fileId) =>
      tx
        .select()
        .from(channelArrival)
        .where(and(eq(channelArrival.workspaceId, workspaceId), eq(channelArrival.fileId, fileId))),
    async insertArrival(row) {
      await tx.insert(channelArrival).values(row);
    },
    async updateArrival(workspaceId, arrivalId, change) {
      await tx.update(channelArrival).set(change).where(arrival(workspaceId, arrivalId));
    },
    async countAcceptedSince(workspaceId, jobId, since) {
      return tx.$count(
        channelArrival,
        and(
          eq(channelArrival.workspaceId, workspaceId),
          eq(channelArrival.jobId, jobId),
          gte(channelArrival.acceptedAt, since),
        ),
      );
    },
    // shortcut: the whole list, paged in the browser; page it here if a job ever holds a few hundred.
    listReview: (workspaceId, jobId, overdue) =>
      tx
        .select()
        .from(channelArrival)
        .where(
          and(
            eq(channelArrival.workspaceId, workspaceId),
            eq(channelArrival.jobId, jobId),
            or(
              eq(channelArrival.status, 'review'),
              and(eq(channelArrival.status, 'waiting'), lt(channelArrival.receivedAt, overdue)),
            ),
          ),
        )
        .orderBy(desc(channelArrival.receivedAt), desc(channelArrival.id)),
  };
}
