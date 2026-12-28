import { anyOf } from '@credalent/db/any-of';
import { inWholeWorkspace } from '@credalent/db/tenant-policy';
import type { Tx } from '@credalent/db/client';
import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, max, ne, notInArray, or, sql } from 'drizzle-orm';
import type { InterviewStore } from '../application/interviews.ts';
import type { ReminderStore } from '../application/reminders.ts';
import { ONGOING } from '../domain/interview.ts';
import { candidateLinks, interview, pendingInterviewers, roundPlans, scorecardDrafts } from './schema.ts';

/**
 * The interviews store over a workspace-scoped transaction. The `workspace_id` filter here is the first layer;
 * row-level security on the transaction's `app.workspace_id` is the second (ADR-005).
 */
export function interviewStore(tx: Tx): InterviewStore {
  return {
    async insert(values) {
      await tx.insert(interview).values(values);
    },
    async find(workspaceId, interviewId) {
      const [row] = await tx
        .select()
        .from(interview)
        .where(and(eq(interview.workspaceId, workspaceId), eq(interview.id, interviewId)));
      return row ?? null;
    },
    // shortcut: compares the links as text, so one meeting pasted in two forms is not seen as shared; compare a normalised
    // link if recruiters are seen to paste one meeting for candidates back to back.
    async othersOnLink(workspaceId, meetingUrl, candidateId) {
      // Every job's, whoever asks (AIV-P1-410): a meeting shared with another job's candidate is still shared. Times only.
      const rows = await inWholeWorkspace(tx, () =>
        tx
          .select({ at: interview.scheduledAt })
          .from(interview)
          .where(
            and(
              eq(interview.workspaceId, workspaceId),
              eq(interview.meetingUrl, meetingUrl),
              ne(interview.candidateId, candidateId),
              isNotNull(interview.scheduledAt),
            ),
          ),
      );
      return rows.flatMap(({ at }) => at ?? []);
    },
    // Every job's (AIV-P1-410): a recruiter in a group must not double-book an interviewer on a job outside their
    // groups. No candidate or job leaves: ids and times for the clash check only.
    // SAFETY: mutation check: bookings without inWholeWorkspace -> job-scope.test.ts "a clash and a shared meeting link" failed
    bookings(workspaceId, interviewerUserId, seesEveryJob) {
      const read = () =>
        tx
          .select({
            id: interview.id,
            interviewerUserId: interview.interviewerUserId,
            scheduledAt: interview.scheduledAt,
          })
          .from(interview)
          .where(
            and(
              eq(interview.workspaceId, workspaceId),
              inArray(interview.status, ['scheduled', 'in_progress']),
              interviewerUserId ? eq(interview.interviewerUserId, interviewerUserId) : undefined,
            ),
          );
      return seesEveryJob ? read() : inWholeWorkspace(tx, read);
    },
    async moveStatus(workspaceId, interviewId, from, to) {
      const moved = await tx
        .update(interview)
        .set({ status: to })
        .where(and(eq(interview.workspaceId, workspaceId), eq(interview.id, interviewId), eq(interview.status, from)))
        .returning({ id: interview.id });
      return moved.length === 1;
    },
    async schedule(workspaceId, interviewId, from, scheduledAt, interviewerUserId) {
      const moved = await tx
        .update(interview)
        .set({ status: 'scheduled', scheduledAt, interviewerUserId })
        .where(and(eq(interview.workspaceId, workspaceId), eq(interview.id, interviewId), eq(interview.status, from)))
        .returning({ id: interview.id });
      return moved.length === 1;
    },
    async lockInterviewers(workspaceId, userIds) {
      // In one order, so two callers that hold several never wait on each other.
      for (const userId of [...new Set(userIds)].toSorted())
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`interviews.interviewer:${workspaceId}:${userId}`}, 0))`,
        );
    },
    async move(workspaceId, interviewId, from, to) {
      const moved = await tx
        .update(interview)
        .set({ scheduledAt: to, timesMoved: sql`${interview.timesMoved} + 1` })
        .where(
          and(
            eq(interview.workspaceId, workspaceId),
            eq(interview.id, interviewId),
            eq(interview.status, 'scheduled'),
            eq(interview.scheduledAt, from),
          ),
        )
        .returning({ id: interview.id });
      return moved.length === 1;
    },
    async setInterviewer(workspaceId, interviewId, from, to) {
      const given = await tx
        .update(interview)
        .set({ interviewerUserId: to })
        .where(
          and(
            eq(interview.workspaceId, workspaceId),
            eq(interview.id, interviewId),
            eq(interview.interviewerUserId, from),
            inArray(interview.status, [...ONGOING]),
          ),
        )
        .returning({ id: interview.id });
      return given.length === 1;
    },
    async setMeetingUrl(workspaceId, interviewId, from, url) {
      const set = await tx
        .update(interview)
        .set({ meetingUrl: url })
        .where(and(eq(interview.workspaceId, workspaceId), eq(interview.id, interviewId), eq(interview.status, from)))
        .returning({ id: interview.id });
      return set.length === 1;
    },
    async closeLinks(workspaceId, interviewIds, at) {
      await tx
        .update(candidateLinks)
        .set({ revokedAt: at })
        .where(
          and(
            eq(candidateLinks.workspaceId, workspaceId),
            inArray(candidateLinks.interviewId, [...interviewIds]),
            isNull(candidateLinks.revokedAt),
          ),
        );
    },
    async moveLinks(workspaceId, from, to) {
      // The same row lock `issue` takes, so a link made for `to` at this moment queues behind the move.
      await tx
        .select({ id: interview.id })
        .from(interview)
        .where(and(eq(interview.workspaceId, workspaceId), eq(interview.id, to)))
        .for('update');
      // One open link per round (AIV-P1-316): `to` has none of its own, so the move never makes a second.
      await tx
        .update(candidateLinks)
        .set({ interviewId: to })
        .where(
          and(
            eq(candidateLinks.workspaceId, workspaceId),
            eq(candidateLinks.interviewId, from),
            isNull(candidateLinks.revokedAt),
          ),
        );
    },
    list(workspaceId, statuses, interviewerUserId, scored) {
      return tx
        .select()
        .from(interview)
        .where(
          and(
            eq(interview.workspaceId, workspaceId),
            // `scored` splits the completed ones by their time (AIV-P1-487): a scorecard in before its start is early.
            scored && statuses.includes('completed')
              ? or(
                  inArray(
                    interview.status,
                    statuses.filter((s) => s !== 'completed'),
                  ),
                  and(
                    eq(interview.status, 'completed'),
                    scored.early
                      ? gt(interview.scheduledAt, scored.now)
                      : or(isNull(interview.scheduledAt), lte(interview.scheduledAt, scored.now)),
                  ),
                )
              : inArray(interview.status, [...statuses]),
            interviewerUserId ? eq(interview.interviewerUserId, interviewerUserId) : undefined,
          ),
        )
        .orderBy(sql`${interview.scheduledAt} asc nulls last`, asc(interview.createdAt), asc(interview.id));
    },
    async findDraft(workspaceId, interviewId) {
      const [row] = await tx
        .select({ competencies: scorecardDrafts.competencies, recommendation: scorecardDrafts.recommendation })
        .from(scorecardDrafts)
        .where(and(eq(scorecardDrafts.workspaceId, workspaceId), eq(scorecardDrafts.interviewId, interviewId)));
      return row ?? null;
    },
    async listDrafts(workspaceId, interviewIds) {
      const rows = await tx
        .select({
          interviewId: scorecardDrafts.interviewId,
          competencies: scorecardDrafts.competencies,
          recommendation: scorecardDrafts.recommendation,
        })
        .from(scorecardDrafts)
        .where(and(eq(scorecardDrafts.workspaceId, workspaceId), anyOf(scorecardDrafts.interviewId, interviewIds)));
      return new Map(rows.map(({ interviewId, ...draft }) => [interviewId, draft]));
    },
    async submittedRecommendations(workspaceId, jobId, candidateId) {
      const rows = await tx
        .select({
          interviewId: scorecardDrafts.interviewId,
          recommendation: scorecardDrafts.recommendation,
          round: interview.round,
          scheduledAt: interview.scheduledAt,
        })
        .from(scorecardDrafts)
        .innerJoin(
          interview,
          and(eq(interview.workspaceId, scorecardDrafts.workspaceId), eq(interview.id, scorecardDrafts.interviewId)),
        )
        .where(
          and(
            eq(scorecardDrafts.workspaceId, workspaceId),
            eq(interview.jobId, jobId),
            eq(interview.status, 'completed'),
            isNotNull(scorecardDrafts.recommendation),
            candidateId === undefined ? undefined : eq(interview.candidateId, candidateId),
          ),
        );
      // `isNotNull` filters in SQL; this narrows the column's type for TypeScript.
      return rows.flatMap((r) =>
        r.recommendation
          ? [
              {
                interviewId: r.interviewId,
                round: r.round,
                recommendation: r.recommendation,
                scheduledAt: r.scheduledAt,
              },
            ]
          : [],
      );
    },
    async deleteDraft(workspaceId, interviewId) {
      const gone = await tx
        .delete(scorecardDrafts)
        .where(and(eq(scorecardDrafts.workspaceId, workspaceId), eq(scorecardDrafts.interviewId, interviewId)))
        .returning({ interviewId: scorecardDrafts.interviewId });
      return gone.length === 1;
    },
    async saveDraft(row) {
      const { interviewId: _id, workspaceId: _workspace, ...values } = row;
      await tx
        .insert(scorecardDrafts)
        .values(row)
        .onConflictDoUpdate({
          target: scorecardDrafts.interviewId,
          set: values,
          setWhere: eq(scorecardDrafts.workspaceId, row.workspaceId),
        });
    },
    async findPlan(workspaceId, jobId) {
      const [row] = await tx
        .select({ rounds: roundPlans.rounds })
        .from(roundPlans)
        .where(
          and(eq(roundPlans.workspaceId, workspaceId), jobId ? eq(roundPlans.jobId, jobId) : isNull(roundPlans.jobId)),
        );
      return row?.rounds ?? null;
    },
    async savePlan(row) {
      await tx
        .insert(roundPlans)
        .values(row)
        .onConflictDoUpdate({
          target: [roundPlans.workspaceId, roundPlans.jobId],
          set: { rounds: row.rounds, updatedBy: row.updatedBy, updatedAt: row.updatedAt },
        });
    },
    async lockRound(workspaceId, applicationId, round) {
      // In id order, so two changes to one round never deadlock.
      await tx
        .select({ id: interview.id })
        .from(interview)
        .where(
          and(
            eq(interview.workspaceId, workspaceId),
            eq(interview.applicationId, applicationId),
            eq(interview.round, round),
          ),
        )
        .orderBy(asc(interview.id))
        .for('update');
    },
    async addPending(row) {
      await tx.insert(pendingInterviewers).values(row);
    },
    pendingOf(workspaceId, by) {
      return tx
        .select()
        .from(pendingInterviewers)
        .where(
          and(
            eq(pendingInterviewers.workspaceId, workspaceId),
            'invitationId' in by
              ? eq(pendingInterviewers.invitationId, by.invitationId)
              : inArray(pendingInterviewers.applicationId, by.applicationIds),
          ),
        );
    },
    async deletePending(workspaceId, id) {
      await tx
        .delete(pendingInterviewers)
        .where(and(eq(pendingInterviewers.workspaceId, workspaceId), eq(pendingInterviewers.id, id)));
    },
    forApplication(workspaceId, applicationId) {
      return tx
        .select()
        .from(interview)
        .where(and(eq(interview.workspaceId, workspaceId), eq(interview.applicationId, applicationId)));
    },
    async highestRound(workspaceId, jobId) {
      // With no job: the interviews of every job that has no plan of its own, which run on the default.
      const ownPlans = tx
        .select({ jobId: roundPlans.jobId })
        .from(roundPlans)
        .where(and(eq(roundPlans.workspaceId, workspaceId), isNotNull(roundPlans.jobId)));
      const [row] = await tx
        .select({ round: max(interview.round) })
        .from(interview)
        .where(
          and(
            eq(interview.workspaceId, workspaceId),
            jobId ? eq(interview.jobId, jobId) : notInArray(interview.jobId, ownPlans),
          ),
        );
      return row?.round ?? 0;
    },
    async deleteAll(workspaceId) {
      await tx.delete(interview).where(eq(interview.workspaceId, workspaceId));
      await tx.delete(roundPlans).where(eq(roundPlans.workspaceId, workspaceId));
    },
  };
}

/** The overdue-scorecard reminders' reads and marks (AIV-P2-008), over a workspace-scoped transaction like `interviewStore`. */
export function reminderStore(tx: Tx): ReminderStore {
  return {
    listOpen(workspaceId, from, to) {
      // Locked until commit, so two passes never remind one interview twice; one a submit holds is left to it.
      return tx
        .select()
        .from(interview)
        .where(
          and(
            eq(interview.workspaceId, workspaceId),
            inArray(interview.status, ['scheduled', 'in_progress', 'scorecard_due']),
            gt(interview.scheduledAt, from),
            lte(interview.scheduledAt, to),
          ),
        )
        .orderBy(asc(interview.scheduledAt), asc(interview.id))
        .for('update', { skipLocked: true });
    },
    async markReminded(workspaceId, interviewId, day) {
      await tx
        .update(interview)
        .set({ scorecardRemindedDay: day })
        .where(and(eq(interview.workspaceId, workspaceId), eq(interview.id, interviewId)));
    },
  };
}
