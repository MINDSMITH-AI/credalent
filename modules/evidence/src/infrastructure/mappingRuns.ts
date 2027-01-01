import type { Tx } from '@credalent/db/client';
import { and, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import type { MappingRunFacts } from '../contracts/index.ts';
import { comparison, item, mapping } from './schema.ts';

/**
 * One workspace's mapping runs as opaque ids, versions and times, and when a person changed a run's answer, for the
 * operator console's counts of what a release moved (AIV-P2-252). Never a link, a level, a quote or any text: the
 * console may read no candidate data (ADR-012 point 7). The `workspace_id` filter, then row-level security (ADR-005).
 * shortcut: reads every run of the workspace; bound it by time when a workspace holds more than a few thousand.
 */
export async function mappingRunFacts(
  tx: Tx,
  workspaceId: string,
  levelChanges: readonly { itemId: string; at: Date }[],
): Promise<MappingRunFacts> {
  const runs = await tx
    .select({
      id: mapping.id,
      candidateId: mapping.candidateId,
      jobId: mapping.jobId,
      rubricVersionId: mapping.rubricVersionId,
      promptVersion: mapping.promptVersion,
      model: mapping.model,
      createdAt: mapping.createdAt,
      // The sources the run read or left out as too long. Null for a run stored before its sources were (no digest).
      sourceIds: sql<
        string[] | null
      >`case when ${mapping.digest} is null then null else array(select s ->> 'sourceId' from jsonb_array_elements(${mapping.sources}) s) || ${mapping.tooLongSourceIds}::text[] end`,
    })
    .from(mapping)
    .where(eq(mapping.workspaceId, workspaceId));
  // A later run copies a resolution with its first time: only the run the person resolved on has one after its start.
  const resolved = await tx
    .select({ mappingId: comparison.mappingId, candidateId: comparison.candidateId, at: comparison.resolvedAt })
    .from(comparison)
    .innerJoin(mapping, and(eq(mapping.workspaceId, comparison.workspaceId), eq(mapping.id, comparison.mappingId)))
    .where(
      and(
        eq(comparison.workspaceId, workspaceId),
        isNotNull(comparison.resolvedAt),
        gte(comparison.resolvedAt, mapping.createdAt),
      ),
    );
  // An item's level can change more than once, and an item recorded from its source belongs to no run.
  const itemIds = [...new Set(levelChanges.map((change) => change.itemId))];
  const items = itemIds.length
    ? await tx
        .select({ id: item.id, mappingId: item.mappingId, candidateId: item.candidateId })
        .from(item)
        .where(and(eq(item.workspaceId, workspaceId), inArray(item.id, itemIds)))
    : [];
  const itemOf = new Map(items.map((found) => [found.id, found]));
  return {
    runs,
    changes: [
      ...resolved.flatMap((r) => (r.at ? [{ mappingId: r.mappingId, candidateId: r.candidateId, at: r.at }] : [])),
      ...levelChanges.flatMap((change) => {
        const found = itemOf.get(change.itemId);
        return found ? [{ mappingId: found.mappingId, candidateId: found.candidateId, at: change.at }] : [];
      }),
    ],
  };
}

/**
 * How many people-and-jobs were mapped in one workspace at or after `since`, for the operator console's cost per person
 * assessed (AIV-P2-253). A count only: no id leaves here.
 */
export async function assessedSince(tx: Tx, workspaceId: string, since: Date): Promise<number> {
  const [found] = await tx
    .select({ n: sql<number>`count(distinct (${mapping.candidateId}, ${mapping.jobId}))::int` })
    .from(mapping)
    .where(and(eq(mapping.workspaceId, workspaceId), gte(mapping.createdAt, since)));
  return found?.n ?? 0;
}
