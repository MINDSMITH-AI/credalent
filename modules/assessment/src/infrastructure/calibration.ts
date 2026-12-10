import type { Tx } from '@credalent/db/client';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { CalibrationStore } from '../application/calibration.ts';
import { calibration, calibrationView } from './schema.ts';

const columns = {
  id: calibration.id,
  jobId: calibration.jobId,
  rubricVersionId: calibration.rubricVersionId,
  candidateIds: calibration.candidateIds,
};

/** The calibration store over a workspace-scoped transaction: the `workspace_id` filter, then row-level security (ADR-005). */
export function calibrationStore(tx: Tx): CalibrationStore {
  return {
    async forVersion(workspaceId, jobId, rubricVersionId) {
      const [row] = await tx
        .select(columns)
        .from(calibration)
        .where(
          and(
            eq(calibration.workspaceId, workspaceId),
            eq(calibration.jobId, jobId),
            eq(calibration.rubricVersionId, rubricVersionId),
          ),
        );
      return row ?? null;
    },
    async byId(workspaceId, id) {
      const [row] = await tx
        .select(columns)
        .from(calibration)
        .where(and(eq(calibration.workspaceId, workspaceId), eq(calibration.id, id)));
      return row ?? null;
    },
    async insert(row) {
      // Two people starting at once: the first insert wins and both read the same six.
      await tx.insert(calibration).values(row).onConflictDoNothing();
    },
    async views(workspaceId, calibrationId) {
      return tx
        .select({
          userId: calibrationView.userId,
          candidateId: calibrationView.candidateId,
          view: calibrationView.view,
          reason: calibrationView.reason,
          origin: calibrationView.origin,
        })
        .from(calibrationView)
        .where(and(eq(calibrationView.workspaceId, workspaceId), eq(calibrationView.calibrationId, calibrationId)))
        .orderBy(asc(calibrationView.recordedAt), asc(calibrationView.userId), asc(calibrationView.candidateId));
    },
    async upsertView(row) {
      await tx
        .insert(calibrationView)
        .values(row)
        .onConflictDoUpdate({
          target: [calibrationView.calibrationId, calibrationView.candidateId, calibrationView.userId],
          set: {
            view: sql`excluded.view`,
            reason: sql`excluded.reason`,
            origin: sql`excluded.origin`,
            recordedAt: sql`excluded.recorded_at`,
          },
        });
    },
  };
}
