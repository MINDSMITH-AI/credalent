import type { Tx } from '@credalent/db/client';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { and, count, countDistinct, eq, inArray, isNotNull, notInArray, sql } from 'drizzle-orm';
import type { InsightsStore, JobIds } from '../application/metrics.ts';
import type { DecisionCounts, HireCounts, ShortlistCounts } from '../domain/metrics.ts';
import { hire, interview, pack, shortlistDecision, workspaceBaseline } from './schema.ts';

/** Only these jobs' rows, for a recruiter in a group (ADR-029 point 11); every job's with null. None reads no row. */
const onJobs = (column: AnyPgColumn, jobIds: JobIds) => (jobIds ? inArray(column, [...jobIds]) : undefined);

/**
 * The read models over a workspace-scoped transaction. The `workspace_id` filter here is the first layer; row-level
 * security on the transaction's `app.workspace_id` is the second (ADR-005).
 */
export function insightsStore(tx: Tx): InsightsStore {
  async function hireCounts(workspaceId: string, jobIds: JobIds): Promise<HireCounts> {
    // SAFETY: mutation check: `onJobs` returning undefined always -> "Figures say what they cover ..." failed
    // (tests/integration/src/group-lists.test.ts: Layla's North Star read Dune Logistics' hire)
    const inWorkspace = and(eq(interview.workspaceId, workspaceId), onJobs(interview.jobId, jobIds));
    const hired = and(eq(hire.workspaceId, workspaceId), onJobs(hire.jobId, jobIds));
    const hiredJobs = tx.select({ jobId: hire.jobId }).from(hire).where(hired);
    const [[hires], [held], [underWay]] = await Promise.all([
      tx.select({ n: count() }).from(hire).where(hired),
      tx
        .select({
          n: count(),
          candidates: countDistinct(interview.applicationId),
          byOwner: sql<number>`count(*) filter (where ${interview.byHiringOwner})::int`,
        })
        .from(interview)
        .where(
          and(
            inWorkspace,
            isNotNull(interview.completedAt),
            inArray(interview.jobId, hiredJobs),
            // Held up to the job's last hire: an interview after it did not go into that hire.
            sql`${interview.completedAt} <= (select max(h.completed_at) from ${hire} h where h.workspace_id = ${interview.workspaceId} and h.job_id = ${interview.jobId})`,
          ),
        ),
      // shortcut: counts every scheduled interview on a job under way, including ones later cancelled (the read model
      // never drops one); consume an interview-cancelled event when these projections leave Projection.
      tx
        .select({
          jobs: countDistinct(interview.jobId),
          n: count(),
          held: sql<number>`count(*) filter (where ${interview.completedAt} is not null)::int`,
          candidates: countDistinct(interview.applicationId),
          byOwner: sql<number>`count(*) filter (where ${interview.byHiringOwner})::int`,
        })
        .from(interview)
        .where(and(inWorkspace, notInArray(interview.jobId, hiredJobs))),
    ]);
    return {
      hires: hires?.n ?? 0,
      interviewsOnHiredJobs: held?.n ?? 0,
      jobsUnderWay: underWay?.jobs ?? 0,
      interviewsOnJobsUnderWay: underWay?.n ?? 0,
      heldOnJobsUnderWay: underWay?.held ?? 0,
      candidatesOnHiredJobs: held?.candidates ?? 0,
      candidatesOnJobsUnderWay: underWay?.candidates ?? 0,
      ownerInterviewsOnHiredJobs: held?.byOwner ?? 0,
      ownerInterviewsOnJobsUnderWay: underWay?.byOwner ?? 0,
    };
  }

  async function shortlistCounts(workspaceId: string, jobIds: JobIds): Promise<ShortlistCounts> {
    const [row] = await tx
      .select({
        decided: count(),
        accepted: sql<number>`count(*) filter (where ${shortlistDecision.accepted})::int`,
        declined: sql<number>`count(*) filter (where not ${shortlistDecision.accepted} and not ${shortlistDecision.held})::int`,
      })
      .from(shortlistDecision)
      .where(
        and(
          eq(shortlistDecision.workspaceId, workspaceId),
          eq(shortlistDecision.hasHiringOwner, true),
          onJobs(shortlistDecision.jobId, jobIds),
        ),
      );
    return { decided: row?.decided ?? 0, accepted: row?.accepted ?? 0, declined: row?.declined ?? 0 };
  }

  async function decisionCounts(workspaceId: string, jobIds: JobIds): Promise<DecisionCounts> {
    // A pack's decision time is its first recorded decision (they are recorded together, AIV-P2-012).
    const decided = tx
      .select({ packId: shortlistDecision.packId, decidedAt: sql<Date>`min(${shortlistDecision.decidedAt})`.as('d') })
      .from(shortlistDecision)
      .where(eq(shortlistDecision.workspaceId, workspaceId))
      .groupBy(shortlistDecision.packId)
      .as('decided');
    const [row] = await tx
      .select({
        n: count(),
        median: sql<
          number | null
        >`percentile_cont(0.5) within group (order by extract(epoch from (${decided.decidedAt} - ${pack.readyAt})) / 86400)`,
      })
      .from(pack)
      .innerJoin(decided, eq(decided.packId, pack.packId))
      .where(and(eq(pack.workspaceId, workspaceId), onJobs(pack.jobId, jobIds)));
    return {
      decided: row?.n ?? 0,
      medianDays: row?.median === null || row?.median === undefined ? null : Number(row.median),
    };
  }

  return {
    hireCounts,
    shortlistCounts,
    decisionCounts,
    async saveBaseline(row) {
      await tx
        .insert(workspaceBaseline)
        .values(row)
        .onConflictDoUpdate({
          target: [workspaceBaseline.workspaceId, workspaceBaseline.metric],
          set: { value: row.value, source: row.source, enteredBy: row.enteredBy, enteredAt: row.enteredAt },
        });
    },
    async baseline(workspaceId, key) {
      const [row] = await tx
        .select({ value: workspaceBaseline.value, source: workspaceBaseline.source })
        .from(workspaceBaseline)
        .where(and(eq(workspaceBaseline.workspaceId, workspaceId), eq(workspaceBaseline.metric, key)));
      return row ?? null;
    },
  };
}

/** The consumers' writes, in the envelope's workspace transaction; each is idempotent on its key. */
/** An interview's application and whether the job's hiring owner holds it, as the event's handler read them. */
type InterviewFacts = { applicationId: string; byHiringOwner: boolean };

export function readModelWriter(tx: Tx) {
  return {
    async interviewScheduled(workspaceId: string, interviewId: string, jobId: string, facts: InterviewFacts) {
      await tx
        .insert(interview)
        .values({ workspaceId, interviewId, jobId, ...facts })
        .onConflictDoUpdate({ target: [interview.workspaceId, interview.interviewId], set: facts });
    },
    async interviewCompleted(workspaceId: string, interviewId: string, jobId: string, at: Date, facts: InterviewFacts) {
      // The first completion wins: a redelivery or a late `InterviewScheduled.v1` never moves it.
      await tx
        .insert(interview)
        .values({ workspaceId, interviewId, jobId, completedAt: at, ...facts })
        .onConflictDoUpdate({
          target: [interview.workspaceId, interview.interviewId],
          set: { completedAt: sql`coalesce(${interview.completedAt}, excluded.completed_at)`, ...facts },
        });
    },
    async shortlistDecided(rows: (typeof shortlistDecision.$inferInsert)[]) {
      // A held member's final decision replaces `accepted` and `held` (AIV-P1-515); `decided_at` stays the first one,
      // which time to decision counts, and so does whether there was a hiring owner: a later one agreed to nothing.
      if (rows.length > 0)
        await tx
          .insert(shortlistDecision)
          .values(rows)
          .onConflictDoUpdate({
            target: [shortlistDecision.workspaceId, shortlistDecision.packId, shortlistDecision.candidateId],
            set: {
              accepted: sql`excluded.accepted`,
              held: sql`excluded.held`,
            },
          });
    },
    /** One row per application: a redelivered `HireCompleted.v1` counts one hire. */
    async hireCompleted(row: typeof hire.$inferInsert) {
      await tx.insert(hire).values(row).onConflictDoNothing();
    },
    async packReady(row: typeof pack.$inferInsert) {
      await tx.insert(pack).values(row).onConflictDoNothing();
    },
  };
}
