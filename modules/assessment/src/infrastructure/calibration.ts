import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import type { Tx } from '@credalent/db/client';
import { and, asc, eq, gte, sql } from 'drizzle-orm';
import type { CalibrationStore, DraftSeal } from '../application/calibration.ts';
import { calibration, calibrationView } from './schema.ts';

const columns = {
  id: calibration.id,
  jobId: calibration.jobId,
  rubricVersionId: calibration.rubricVersionId,
  candidateIds: calibration.candidateIds,
};

/** One workspace's calibration views recorded at or after `since`: the view and its time only (AIV-P5-024). */
export const calibrationViewsSince = (tx: Tx, workspaceId: string, since: Date) =>
  tx
    .select({ view: calibrationView.view, recordedAt: calibrationView.recordedAt })
    .from(calibrationView)
    .where(and(eq(calibrationView.workspaceId, workspaceId), gte(calibrationView.recordedAt, since)));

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

// "Calibrate with AI" (AIV-P2-142): the server seals each draft it produced, and only a view confirmed with its seal,
// unchanged, is stored as `ai_draft`. Nothing is stored before a person confirms, so the seal travels with the draft
// in the browser. HMAC-SHA256 with a key derived by HKDF from the app's secret for this purpose alone, so the secret is
// never used for two things.

/**
 * A seal key from `secret` (the app's session secret, at least 32 characters). A seal never expires until the secret
 * rotates: it only labels a confirmed view's origin, and a replay records the same person's same view again.
 */
export function draftSeal(secret: string): DraftSeal {
  const key = Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), 'credalent calibration draft seal v1', 32));
  const mac = (fields: readonly string[]) => createHmac('sha256', key).update(JSON.stringify(fields)).digest();
  return {
    sign: (fields) => mac(fields).toString('base64url'),
    verify(fields, seal) {
      const given = Buffer.from(seal, 'base64url');
      const expected = mac(fields);
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
  };
}
