import type { Tx } from '@credalent/db/client';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { LiveTaskStore } from '../application/liveTasks.ts';
import { interview, liveTaskAttempt, liveTaskLibrary, liveTaskPrompt } from './schema.ts';

/** Live tasks (AIV-P2-055) over a workspace-scoped transaction: the workspace filter, then row-level security. */
export function liveTaskStore(tx: Tx): LiveTaskStore {
  const forInterview = (workspaceId: string, interviewId: string) =>
    tx
      .select()
      .from(liveTaskAttempt)
      .where(and(eq(liveTaskAttempt.workspaceId, workspaceId), eq(liveTaskAttempt.interviewId, interviewId)))
      .orderBy(desc(liveTaskAttempt.revealedAt), desc(liveTaskAttempt.id));
  const trails = async (workspaceId: string, attemptIds: readonly string[]) =>
    attemptIds.length === 0
      ? []
      : tx
          .select()
          .from(liveTaskPrompt)
          .where(and(eq(liveTaskPrompt.workspaceId, workspaceId), inArray(liveTaskPrompt.attemptId, [...attemptIds])))
          .orderBy(asc(liveTaskPrompt.attemptId), asc(liveTaskPrompt.sequence));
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
    sentForRound: (workspaceId, applicationId, round) =>
      tx
        .select({ attempt: liveTaskAttempt })
        .from(liveTaskAttempt)
        .innerJoin(
          interview,
          and(eq(interview.workspaceId, liveTaskAttempt.workspaceId), eq(interview.id, liveTaskAttempt.interviewId)),
        )
        .where(
          and(
            eq(liveTaskAttempt.workspaceId, workspaceId),
            eq(liveTaskAttempt.sentToPage, true),
            eq(interview.applicationId, applicationId),
            eq(interview.round, round),
          ),
        )
        .orderBy(desc(liveTaskAttempt.revealedAt), desc(liveTaskAttempt.id))
        .then((rows) => rows.map((row) => row.attempt)),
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
    async scenariosOnJob(workspaceId, jobId) {
      const rows = await tx
        .select({ scenario: liveTaskAttempt.scenario })
        .from(liveTaskAttempt)
        .where(and(eq(liveTaskAttempt.workspaceId, workspaceId), eq(liveTaskAttempt.jobId, jobId)));
      return rows.map((r) => r.scenario);
    },
    trails,
    async lockTrail(workspaceId, attemptId) {
      // A lock on the attempt's id until commit, not on its row: two prompts at once queue and the second counts the
      // first, while the page's autosave, which updates the row, never waits on a model call.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`live_task_prompt:${attemptId}`}, 0))`);
      return trails(workspaceId, [attemptId]);
    },
    async addTurn(turn) {
      await tx.insert(liveTaskPrompt).values(turn);
    },
    async answerTurn(workspaceId, turnId, answer) {
      const done = await tx
        .update(liveTaskPrompt)
        .set(answer)
        .where(and(eq(liveTaskPrompt.workspaceId, workspaceId), eq(liveTaskPrompt.id, turnId)))
        .returning({ id: liveTaskPrompt.id });
      return done.length === 1;
    },
    async removeTurn(workspaceId, turnId) {
      await tx
        .delete(liveTaskPrompt)
        .where(and(eq(liveTaskPrompt.workspaceId, workspaceId), eq(liveTaskPrompt.id, turnId)));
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
