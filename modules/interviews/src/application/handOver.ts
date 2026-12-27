// A person who leaves the workspace hands their open interviews to someone else (AIV-P2-213).
import type { JobResource, WorkspaceContext } from '@credalent/workspaces';
import { effectiveStatus, InterviewError, ONGOING, type Interview } from '../domain/interview.ts';
import type { OfferPorts } from './offers.ts';

/**
 * An interview someone still has to hold or score: who else is on its round (they cannot take it as well), and whether
 * it was held already and only its scorecard is missing.
 */
export type OpenInterview = Pick<Interview, 'id' | 'jobId' | 'candidateId'> & { onRound: string[]; held: boolean };

export type HandOverPorts = OfferPorts & {
  /** Appends `interview.handed_over` in the caller's transaction, as its last statement: opaque ids only. */
  auditHandedOver?(
    ctx: WorkspaceContext,
    entry: {
      interviewId: string;
      jobId: string;
      candidateId: string;
      from: string;
      to: string;
      /** The leaver's unsubmitted scorecard was deleted: that there was one, never what it said. */
      draftDropped: boolean;
    },
  ): Promise<void>;
};

export function handOverUseCases(ports: HandOverPorts) {
  const { storeFor, offersFor, authorize, now } = ports;

  const onRound = async (ctx: WorkspaceContext, interview: Interview) =>
    (await storeFor(ctx.tx).forApplication(ctx.workspaceId, interview.applicationId))
      .filter((o) => o.round === interview.round && o.status !== 'cancelled' && o.id !== interview.id)
      .map((o) => o.interviewerUserId);

  const openOf = async (ctx: WorkspaceContext, userId: string) => {
    const offered = new Set(
      (await offersFor(ctx.tx).list(ctx.workspaceId))
        .filter((o) => o.interviewerUserId === userId && !o.pickedAt)
        .map((o) => o.interviewId),
    );
    return (await storeFor(ctx.tx).list(ctx.workspaceId, ONGOING)).filter(
      (i) => i.interviewerUserId === userId || (i.status === 'to_schedule' && offered.has(i.id)),
    );
  };

  return {
    /**
     * Admins (`member.invite`): the interviews this person holds that are not completed or cancelled, and those whose
     * offered times name them. The jobs are not narrowed: the owner and admins see every job.
     * With `receivers`, the list a removal acts on: this person's bookings and theirs are held until commit, so nobody
     * can book an interview for someone who is just being removed. Whoever books one waits, then finds them gone.
     */
    async listOpenInterviewsOf(
      ctx: WorkspaceContext,
      userId: string,
      receivers?: readonly string[],
    ): Promise<OpenInterview[]> {
      await authorize(ctx, 'member.invite');
      if (receivers) {
        // SAFETY: the rounds first, then every interviewer in one call: the one order scheduling takes them in, so the two
        // never wait on each other. The list is read again below, once they are held.
        const rounds = new Map((await openOf(ctx, userId)).map((i) => [`${i.applicationId} ${i.round}`, i]));
        for (const [, i] of [...rounds].toSorted(([x], [y]) => x.localeCompare(y)))
          await storeFor(ctx.tx).lockRound(ctx.workspaceId, i.applicationId, i.round);
        await storeFor(ctx.tx).lockInterviewers(ctx.workspaceId, [userId, ...receivers]);
      }
      const found: OpenInterview[] = [];
      for (const i of await openOf(ctx, userId))
        found.push({
          id: i.id,
          jobId: i.jobId,
          candidateId: i.candidateId,
          onRound: await onRound(ctx, i),
          held: ['in_progress', 'scorecard_due'].includes(effectiveStatus(i, now())),
        });
      return found;
    },

    /**
     * Admins: `to` takes the interview from `from`, with its times offered and the duty to fill in its scorecard.
     * `alongside` queues their email when it has a time, before the audit entry. Throws `InterviewError`:
     * `status_move` when it ended or is no longer `from`'s, `interviewer_not_on_job`, `already_on_panel`.
     * shortcut: the new interviewer's other bookings at that hour are not checked; warn as scheduling does if it is common.
     * shortcut: the person who leaves is not told and keeps the calendar file; send a cancellation when interviewer
     * emails can be withdrawn.
     */
    async handOverInterview(
      ctx: WorkspaceContext,
      interviewId: string,
      { from, to }: { from: string; to: string },
      alongside?: () => Promise<void>,
    ): Promise<void> {
      if (!ports.auditHandedOver) throw new Error('The hand-over audit is not wired in this app');
      await authorize(ctx, 'member.invite');
      const store = storeFor(ctx.tx);
      const seen = await store.find(ctx.workspaceId, interviewId);
      if (!seen) throw new InterviewError('interview_not_found');
      await store.lockRound(ctx.workspaceId, seen.applicationId, seen.round);
      await store.lockInterviewers(ctx.workspaceId, [to]);
      // SAFETY: read again under the locks: it may have been submitted, cancelled or booked meanwhile.
      const interview = await store.find(ctx.workspaceId, interviewId);
      const job: JobResource | null = interview && (await ports.jobResource(ctx, interview.jobId));
      if (!interview || !job) throw new InterviewError('interview_not_found');
      if (!(await ports.canInterview(ctx, to, job))) throw new InterviewError('interviewer_not_on_job');
      if ((await onRound(ctx, interview)).includes(to)) throw new InterviewError('already_on_panel');
      const held =
        ONGOING.includes(interview.status) && (await store.setInterviewer(ctx.workspaceId, interviewId, from, to));
      const offered = await offersFor(ctx.tx).setInterviewer(ctx.workspaceId, interviewId, from, to);
      if (!held && !offered) throw new InterviewError('status_move');
      // SAFETY: a draft is its interviewer's unsubmitted word (holdsScorecard, AGENTS.md 1.6): nobody submits another
      // person's as their own, so the new interviewer starts with an empty scorecard.
      const draftDropped = held && (await store.deleteDraft(ctx.workspaceId, interviewId));
      if (held) {
        await ports.cancelReminder?.(ctx, interviewId);
        await ports.cancelInvitation?.(ctx, interview);
        if (interview.scheduledAt) await alongside?.();
      }
      await ports.auditHandedOver(ctx, {
        interviewId,
        jobId: interview.jobId,
        candidateId: interview.candidateId,
        from,
        to,
        draftDropped,
      });
    },
  };
}
