import type { ErasureParticipant } from '@credalent/db/consumer';
import { and, eq, sql } from 'drizzle-orm';
import { calibration, calibrationView, result } from './schema.ts';

/**
 * Assessment's erasure participant (AIV-P1-406): the person's scored results (their explanations, first passes, questions,
 * interview changes and outcomes cascade), their calibration views, and their id in each calibration's six.
 */
export const assessmentErasure: ErasureParticipant = {
  name: 'assessment',
  async erase(tx, workspaceId, personId) {
    const results = await tx
      .delete(result)
      .where(and(eq(result.workspaceId, workspaceId), eq(result.candidateId, personId)))
      .returning({ id: result.id });
    const views = await tx
      .delete(calibrationView)
      .where(and(eq(calibrationView.workspaceId, workspaceId), eq(calibrationView.candidateId, personId)))
      .returning({ id: calibrationView.calibrationId });
    // A calibration of the person alone goes (at least one candidate, calibration_candidates_check); views cascade.
    const alone = await tx
      .delete(calibration)
      .where(and(eq(calibration.workspaceId, workspaceId), sql`${calibration.candidateIds} = array[${personId}::uuid]`))
      .returning({ id: calibration.id });
    const calibrations = await tx
      .update(calibration)
      .set({ candidateIds: sql`array_remove(${calibration.candidateIds}, ${personId}::uuid)` })
      .where(and(eq(calibration.workspaceId, workspaceId), sql`${personId}::uuid = any(${calibration.candidateIds})`))
      .returning({ id: calibration.id });
    return { result: results.length, calibration_view: views.length, calibration: alone.length + calibrations.length };
  },
};
