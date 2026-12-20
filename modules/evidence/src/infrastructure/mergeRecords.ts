import { DbQueryError, type Tx } from '@credalent/db/client';
import { enqueue } from '@credalent/db/outbox';
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { EvidenceRecordedV1 } from '../contracts/index.ts';
import { githubProof, item, keptRead, mergedPullRequest, outbox, request, source } from './schema.ts';

/** What a duplicate merge moved (AIV-P1-018), stored with the merge and read back for its undo. */
const movedSchema = z.strictObject({
  sourceIds: z.array(z.uuid()),
  requestIds: z.array(z.uuid()),
  /** The requests whose GitHub proof moved; absent on a merge stored before proofs. */
  proofRequestIds: z.array(z.uuid()).default([]),
  /** Reads kept while held (AIV-P2-160) that moved; absent on a merge stored before them. */
  kept: z.array(z.strictObject({ kind: z.enum(['repository', 'link', 'profile']), address: z.string() })).default([]),
});

type Moved = z.infer<typeof movedSchema>;

// A source whose move would break a uniqueness rule stays: the survivor already holds the same link, repository or
// pull request, or a near-duplicate flag joins it to the survivor's own source.
const kept = (error: unknown) => error instanceof DbQueryError && (error.code === '23505' || error.code === '23514');

/**
 * Moves one source to `toId`; its items, reads, notes and flags follow by ON UPDATE CASCADE (0028). False when the
 * source is not `fromId`'s (nothing moved).
 */
async function moveSource(tx: Tx, workspaceId: string, sourceId: string, fromId: string, toId: string) {
  const moved = await tx
    .update(source)
    .set({ candidateId: toId })
    .where(and(eq(source.workspaceId, workspaceId), eq(source.id, sourceId), eq(source.candidateId, fromId)))
    .returning({ id: source.id });
  if (moved.length === 0) return false;
  // Merged pull requests name the candidate beside their item; they follow the item's source.
  await tx
    .update(mergedPullRequest)
    .set({ candidateId: toId })
    .where(
      and(
        eq(mergedPullRequest.workspaceId, workspaceId),
        inArray(
          mergedPullRequest.itemId,
          tx
            .select({ id: item.id })
            .from(item)
            .where(and(eq(item.workspaceId, workspaceId), eq(item.sourceId, sourceId))),
        ),
      ),
    );
  return true;
}

const sourcesOf = async (tx: Tx, workspaceId: string, candidateId: string) =>
  (
    await tx
      .select({ id: source.id })
      .from(source)
      .where(and(eq(source.workspaceId, workspaceId), eq(source.candidateId, candidateId)))
      .orderBy(asc(source.createdAt), asc(source.id))
  ).map((r) => r.id);

async function moveRequests(tx: Tx, workspaceId: string, fromId: string, toId: string, ids?: string[]) {
  // One open request per candidate and job: an open one stays when the target already has one for that job.
  const rows = await tx
    .update(request)
    .set({ candidateId: toId })
    .where(
      and(
        eq(request.workspaceId, workspaceId),
        eq(request.candidateId, fromId),
        ids ? inArray(request.id, ids) : undefined,
        sql`(${request.status} = 'closed' or not exists (select 1 from ${request} r where r.workspace_id = ${workspaceId}
          and r.candidate_id = ${toId} and r.job_id = "request"."job_id" and r.status <> 'closed'))`,
      ),
    )
    .returning({ id: request.id });
  return rows.map((r) => r.id);
}

/** A proof of a GitHub account is the person's (AIV-P2-111): all of them move, a request left behind too. */
async function moveProofs(tx: Tx, workspaceId: string, fromId: string, toId: string, ids?: string[]) {
  const rows = await tx
    .update(githubProof)
    .set({ candidateId: toId })
    .where(
      and(
        eq(githubProof.workspaceId, workspaceId),
        eq(githubProof.candidateId, fromId),
        ids ? inArray(githubProof.requestId, ids) : undefined,
      ),
    )
    .returning({ requestId: githubProof.requestId });
  return rows.map((r) => r.requestId);
}

/**
 * A person's evidence for a duplicate merge (AIV-P1-018), in the merge's transaction. Moves each source (and what
 * hangs off it) and the open evidence requests to the survivor, then writes `EvidenceRecorded.v1` so the survivor is
 * mapped and assessed again (AIV-P1-027, AIV-P1-031); the undo moves back exactly those and does the same for both.
 * Mapping runs and assessment results are history and stay where they are: the new run replaces them. Not authorised
 * itself: apps wire it into `createCandidates`, whose merge authorises the change.
 */
/**
 * Moves the reads kept while held (AIV-P2-160), all of them or `only` those, except one the target already keeps.
 */
// shortcut: moved onto someone not held, they stay unread (no release drains them); queue them here if pilots merge a
// held duplicate into an assessed person and miss the links.
async function moveKept(tx: Tx, workspaceId: string, fromId: string, toId: string, only?: Moved['kept']) {
  const rows = await tx
    .select({ kind: keptRead.kind, address: keptRead.address })
    .from(keptRead)
    .where(
      and(
        eq(keptRead.workspaceId, workspaceId),
        eq(keptRead.candidateId, fromId),
        sql`not exists (select 1 from ${keptRead} k where k.workspace_id = ${workspaceId} and k.candidate_id = ${toId}
          and k.kind = "kept_read"."kind" and k.address = "kept_read"."address")`,
      ),
    );
  const moving = rows.filter((r) => !only || only.some((o) => o.kind === r.kind && o.address === r.address));
  for (const { kind, address } of moving)
    await tx
      .update(keptRead)
      .set({ candidateId: toId })
      .where(
        and(
          eq(keptRead.workspaceId, workspaceId),
          eq(keptRead.candidateId, fromId),
          eq(keptRead.kind, kind),
          eq(keptRead.address, address),
        ),
      );
  return moving;
}

export function createEvidenceRecords(now: () => Date = () => new Date()) {
  /** Assess the candidate again for every job they applied to, if they have evidence at all. */
  async function reassess(tx: Tx, workspaceId: string, candidateId: string, dedupeKey: string) {
    const [sourceId] = await sourcesOf(tx, workspaceId, candidateId);
    if (sourceId)
      await enqueue(tx, outbox, EvidenceRecordedV1, {
        workspaceId,
        payload: { candidateId, sourceId, itemIds: [] },
        dedupeKey,
        occurredAt: now(),
      });
  }

  return {
    async count(tx: Tx, workspaceId: string, candidateId: string) {
      const [row] = await tx
        .select({ n: count() })
        .from(source)
        .where(and(eq(source.workspaceId, workspaceId), eq(source.candidateId, candidateId)));
      return row?.n ?? 0;
    },

    async move(tx: Tx, workspaceId: string, fromId: string, toId: string, mergeId: string) {
      const sourceIds: string[] = [];
      for (const id of await sourcesOf(tx, workspaceId, fromId)) {
        try {
          // A savepoint, so a source that must stay leaves the merge's transaction usable.
          if (await tx.transaction((sp) => moveSource(sp, workspaceId, id, fromId, toId))) sourceIds.push(id);
        } catch (error) {
          if (!kept(error)) throw error;
        }
      }
      const requestIds = await moveRequests(tx, workspaceId, fromId, toId);
      const proofRequestIds = await moveProofs(tx, workspaceId, fromId, toId);
      const keptReads = await moveKept(tx, workspaceId, fromId, toId);
      await reassess(tx, workspaceId, toId, `merge:${mergeId}:${toId}`);
      return {
        moved: { sourceIds, requestIds, proofRequestIds, kept: keptReads } satisfies z.infer<typeof movedSchema>,
        count: sourceIds.length,
      };
    },

    async restore(tx: Tx, workspaceId: string, fromId: string, toId: string, stored: unknown, mergeId: string) {
      const moved = movedSchema.parse(stored);
      for (const id of moved.sourceIds) await moveSource(tx, workspaceId, id, toId, fromId);
      if (moved.requestIds.length > 0) await moveRequests(tx, workspaceId, toId, fromId, moved.requestIds);
      // Also a proof recorded after the merge through a request that goes back.
      await moveProofs(tx, workspaceId, toId, fromId, [...moved.proofRequestIds, ...moved.requestIds]);
      await moveKept(tx, workspaceId, toId, fromId, moved.kept);
      await reassess(tx, workspaceId, fromId, `unmerge:${mergeId}:${fromId}`);
      await reassess(tx, workspaceId, toId, `unmerge:${mergeId}:${toId}`);
    },
  };
}
