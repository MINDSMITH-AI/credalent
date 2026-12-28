import type { Tx } from '@credalent/db';
import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { MatchStore } from '../application/matchRun.ts';
import { matchCheck, matchRun } from './schema.ts';

const ofRun = (workspaceId: string, runId: string) =>
  and(eq(matchRun.workspaceId, workspaceId), eq(matchRun.id, runId));
const ofPerson = (workspaceId: string, jobId: string, candidateId: string) =>
  and(eq(matchCheck.workspaceId, workspaceId), eq(matchCheck.jobId, jobId), eq(matchCheck.candidateId, candidateId));
const inState = (workspaceId: string, runId: string, state: 'waiting' | 'queued') =>
  and(eq(matchCheck.workspaceId, workspaceId), eq(matchCheck.runId, runId), eq(matchCheck.state, state));

/** The match run tables over a workspace-scoped transaction: the repository's filter here, row-level security below. */
export function matchStore(tx: Tx): MatchStore {
  return {
    async latestRun(workspaceId, jobId) {
      // The unfinished one first: there is at most one.
      const [row] = await tx
        .select()
        .from(matchRun)
        .where(and(eq(matchRun.workspaceId, workspaceId), eq(matchRun.jobId, jobId)))
        .orderBy(sql`${matchRun.finishedAt} is not null`, desc(matchRun.startedAt), desc(matchRun.id))
        .limit(1);
      return row ?? null;
    },
    async lockRun(workspaceId, runId) {
      const [row] = await tx.select().from(matchRun).where(ofRun(workspaceId, runId)).for('update');
      return row ?? null;
    },
    async insertRun(run) {
      const rows = await tx.insert(matchRun).values(run).onConflictDoNothing().returning({ id: matchRun.id });
      return rows.length > 0;
    },
    async touchRun(workspaceId, runId, at) {
      // A finished run keeps its own day: a later touch would carry its "budget used up" into the next one.
      await tx
        .update(matchRun)
        .set({ updatedAt: at })
        .where(and(ofRun(workspaceId, runId), isNull(matchRun.finishedAt)));
    },
    async finishRun(workspaceId, runId, at, stopped) {
      await tx
        .update(matchRun)
        .set({ updatedAt: at, finishedAt: at, stopped })
        .where(and(ofRun(workspaceId, runId), isNull(matchRun.finishedAt)));
    },
    checks(workspaceId, jobId) {
      return tx
        .select()
        .from(matchCheck)
        .where(and(eq(matchCheck.workspaceId, workspaceId), eq(matchCheck.jobId, jobId)));
    },
    async check(workspaceId, jobId, candidateId) {
      const [row] = await tx
        .select()
        .from(matchCheck)
        .where(ofPerson(workspaceId, jobId, candidateId));
      return row ?? null;
    },
    async putChecks(rows) {
      if (rows.length === 0) return;
      await tx
        .insert(matchCheck)
        .values([...rows])
        .onConflictDoUpdate({
          target: [matchCheck.workspaceId, matchCheck.jobId, matchCheck.candidateId],
          set: {
            runId: sql`excluded.run_id`,
            rubricVersionId: sql`excluded.rubric_version_id`,
            state: sql`excluded.state`,
            signature: sql`excluded.signature`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    },
    async setCheck(workspaceId, jobId, candidateId, patch) {
      await tx
        .update(matchCheck)
        .set(patch)
        .where(ofPerson(workspaceId, jobId, candidateId));
    },
    async deleteCheck(workspaceId, jobId, candidateId) {
      await tx.delete(matchCheck).where(ofPerson(workspaceId, jobId, candidateId));
    },
    waiting(workspaceId, runId, limit) {
      return tx
        .select()
        .from(matchCheck)
        .where(inState(workspaceId, runId, 'waiting'))
        .orderBy(asc(matchCheck.candidateId))
        .limit(limit);
    },
    async hasQueued(workspaceId, runId) {
      const rows = await tx
        .select({ candidateId: matchCheck.candidateId })
        .from(matchCheck)
        .where(inState(workspaceId, runId, 'queued'))
        .limit(1);
      return rows.length > 0;
    },
    async matched(workspaceId, jobIds) {
      if (jobIds.length === 0) return new Map();
      const rows = await tx
        .select({ jobId: matchCheck.jobId, candidateId: matchCheck.candidateId })
        .from(matchCheck)
        .where(and(eq(matchCheck.workspaceId, workspaceId), inArray(matchCheck.jobId, [...jobIds])));
      const byJob = new Map<string, Set<string>>();
      for (const r of rows) byJob.set(r.jobId, (byJob.get(r.jobId) ?? new Set()).add(r.candidateId));
      return byJob;
    },
    async jobsCheckedSince(workspaceId, candidateId, since) {
      const rows = await tx
        .select({ jobId: matchCheck.jobId })
        .from(matchCheck)
        .where(
          and(
            eq(matchCheck.workspaceId, workspaceId),
            eq(matchCheck.candidateId, candidateId),
            gte(matchCheck.updatedAt, since),
          ),
        )
        .orderBy(asc(matchCheck.jobId));
      return rows.map((r) => r.jobId);
    },
  };
}
