import type { Tx } from '@credalent/db/client';
import { and, desc, eq } from 'drizzle-orm';
import type { LiveTaskStore } from '../application/liveTasks.ts';
import { interview, liveTaskAttempt, liveTaskLibrary } from './schema.ts';

/** Live tasks (AIV-P2-055) over a workspace-scoped transaction: the workspace filter, then row-level security. */
export function liveTaskStore(tx: Tx): LiveTaskStore {
  const forInterview = (workspaceId: string, interviewId: string) =>
    tx
      .select()
      .from(liveTaskAttempt)
      .where(and(eq(liveTaskAttempt.workspaceId, workspaceId), eq(liveTaskAttempt.interviewId, interviewId)))
      .orderBy(desc(liveTaskAttempt.revealedAt), desc(liveTaskAttempt.id));
  return {
    async lockAttempts(workspaceId, interviewId) {
      // The interview's row, as a candidate link's issue locks it, so two reveals queue and the second sees the first.
      await tx
        .select({ id: interview.id })
        .from(interview)
        .where(and(eq(interview.workspaceId, workspaceId), eq(interview.id, interviewId)))
        .for('update');
      return forInterview(workspaceId, interviewId);
    },
    forInterview,
    async insert(attempt) {
      await tx.insert(liveTaskAttempt).values(attempt);
    },
    async find(workspaceId, attemptId) {
      const [row] = await tx
        .select()
        .from(liveTaskAttempt)
        .where(and(eq(liveTaskAttempt.workspaceId, workspaceId), eq(liveTaskAttempt.id, attemptId)));
      return row ?? null;
    },
    async findByHash(workspaceId, tokenHash) {
      const [row] = await tx
        .select()
        .from(liveTaskAttempt)
        .where(and(eq(liveTaskAttempt.workspaceId, workspaceId), eq(liveTaskAttempt.tokenHash, tokenHash)));
      return row ?? null;
    },
    async update(workspaceId, attemptId, from, patch) {
      const moved = await tx
        .update(liveTaskAttempt)
        .set(patch)
        .where(
          and(
            eq(liveTaskAttempt.workspaceId, workspaceId),
            eq(liveTaskAttempt.id, attemptId),
            eq(liveTaskAttempt.status, from),
          ),
        )
        .returning({ id: liveTaskAttempt.id });
      return moved.length === 1;
    },
    library(workspaceId) {
      return tx
        .select()
        .from(liveTaskLibrary)
        .where(eq(liveTaskLibrary.workspaceId, workspaceId))
        .orderBy(desc(liveTaskLibrary.createdAt), desc(liveTaskLibrary.id));
    },
    async saveToLibrary(task) {
      await tx.insert(liveTaskLibrary).values(task);
    },
  };
}
