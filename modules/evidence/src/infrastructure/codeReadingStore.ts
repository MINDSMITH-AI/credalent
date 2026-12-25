import type { Tx } from '@credalent/db/client';
import { and, asc, eq } from 'drizzle-orm';
import type { CodeReadingStore } from '../application/codeReading.ts';
import { codeReading, competencyLink, item } from './schema.ts';

/** Code readings over a workspace-scoped transaction: the workspace filter here, row-level security below it. */
export function codeReadingStore(tx: Tx): CodeReadingStore {
  return {
    list(workspaceId, candidateId, jobId, lock) {
      const rows = tx
        .select()
        .from(codeReading)
        .where(
          and(
            eq(codeReading.workspaceId, workspaceId),
            eq(codeReading.candidateId, candidateId),
            eq(codeReading.jobId, jobId),
          ),
        )
        .orderBy(asc(codeReading.sourceId), asc(codeReading.competencyId));
      return lock ? rows.for('update') : rows;
    },
    async save(reading) {
      await tx
        .insert(codeReading)
        .values(reading)
        .onConflictDoUpdate({
          target: [codeReading.workspaceId, codeReading.sourceId, codeReading.jobId, codeReading.competencyId],
          set: reading,
        });
    },
    async remove({ workspaceId, sourceId, jobId, competencyId }) {
      await tx
        .delete(codeReading)
        .where(
          and(
            eq(codeReading.workspaceId, workspaceId),
            eq(codeReading.sourceId, sourceId),
            eq(codeReading.jobId, jobId),
            eq(codeReading.competencyId, competencyId),
          ),
        );
    },
    async insertItem(row, { jobId, competencyId, level }) {
      await tx.insert(item).values(row);
      await tx
        .insert(competencyLink)
        .values({ workspaceId: row.workspaceId, itemId: row.id, jobId, competencyId, level });
    },
    async unlink(workspaceId, itemId) {
      await tx
        .delete(competencyLink)
        .where(and(eq(competencyLink.workspaceId, workspaceId), eq(competencyLink.itemId, itemId)));
    },
  };
}
