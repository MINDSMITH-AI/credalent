'use server';

import {
  InterviewError,
  meetingUrlSchema,
  type Clash as StoredClash,
  type MeetingAttempt,
  type InterviewErrorCode,
} from '@credalent/interviews';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getInterviews } from '@/server/interviews';
import { getTeams } from '@/server/teams';
import { inActiveWorkspace, workspaceSteps } from '@/server/workspace';
import {
  rescheduleSchema,
  scheduleSchema,
  type Clash,
  type ScheduleError,
  type ScheduleResult,
} from '../domain/schedule.ts';
import { queueInterviewerEmail } from './interviewerEmail.ts';

// The module's refusals both actions share, as the dialog says them; anything unexpected is logged by name only.
const REFUSALS: Partial<Record<InterviewErrorCode, ScheduleError>> = {
  time_in_past: 'pastTime',
  interviewer_not_on_job: 'notOnJob',
  interviewer_has_draft: 'hasDraft',
  already_on_panel: 'onPanel',
  same_time: 'sameTime',
};
function refused(error: unknown, message: string): ScheduleResult {
  unstable_rethrow(error);
  if (error instanceof ForbiddenError) forbidden();
  if (error instanceof InterviewError) {
    if (error.code === 'interview_not_found') notFound();
    const said = REFUSALS[error.code];
    const { interviewerUserId } = error;
    if (said) return { ok: false, error: said, ...(interviewerUserId && { interviewerUserId }) };
  }
  log.error({ area: 'interviews', 'error.type': error instanceof Error ? error.name : 'unknown' }, message);
  return { ok: false, error: 'failed' };
}

const kept = (clashes: Clash[]) =>
  clashes.map(({ interviewerUserId, at }) => ({ interviewerUserId, clashAt: new Date(at) }));
const clashed = (clashes: StoredClash[]): ScheduleResult => ({
  ok: false,
  error: 'clash',
  clashes: clashes.map(({ interviewerUserId, clashAt }) => ({ interviewerUserId, at: clashAt.toISOString() })),
});

/**
 * Gives an interview its time and interviewer (AIV-P2-007). The interviews module authorises it (admins and
 * recruiters on the job), refuses a past time and warns of the interviewer's clash; a hiring owner or interviewer gets
 * the 403 page. The interviewer is emailed the scorecard link and a calendar file in the same transaction (AIV-P2-091);
 * the candidate is contacted only by the invitation's own confirmed send (AIV-P2-090). Logs ids and error names only.
 */
export async function scheduleInterview(input: unknown): Promise<ScheduleResult> {
  const parsed = scheduleSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return {
      ok: false,
      error: field === 'interviewerUserId' ? 'noInterviewer' : field === 'meetingUrl' ? 'linkRefused' : 'pastTime',
    };
  }
  // The link is never logged or repeated: a refusal names the field only (AIV-P1-197).
  if (parsed.data.meetingUrl && !meetingUrlSchema.safeParse(parsed.data.meetingUrl).success)
    return { ok: false, error: 'linkRefused' };
  const { createMeeting, ...posted } = parsed.data;
  const slot = {
    ...posted,
    scheduledAt: new Date(posted.scheduledAt),
    keepClashes: kept(posted.keepClashes),
  };
  // Both in the workspace the first finds, should the member switch while Microsoft answers.
  const step = workspaceSteps();
  let result;
  let meeting: MeetingAttempt = {};
  try {
    // The Teams meeting first, outside the transaction (AIV-P1-198); without one the interview is scheduled all the same.
    if (createMeeting && !slot.meetingUrl) meeting = await getTeams().createTeamsMeeting(step, slot);
    result = await step(async (ctx) => {
      // Each interviewer's email and calendar file, the panel's too (AIV-P1-281), in the same transaction before its
      // audit (AIV-P2-091); a clash never reaches it.
      return getInterviews().scheduleInterview(
        ctx,
        { ...slot, ...(meeting.joinUrl && { meetingUrl: meeting.joinUrl }) },
        async (ids) => {
          for (const id of ids) await queueInterviewerEmail(ctx, id);
        },
      );
    });
  } catch (error) {
    if (error instanceof InterviewError && (error.code === 'not_schedulable' || error.code === 'status_move')) {
      // Scheduled, started or changed by someone else meanwhile: retrying cannot help, and nothing failed.
      log.info({ area: 'interviews', 'error.code': error.code }, 'schedule refused');
      return { ok: false, error: 'changed' };
    }
    return refused(error, 'schedule interview failed');
  }
  if (result.status === 'clash') return clashed(result.clashes);
  log.info({ area: 'interviews', interviewId: parsed.data.interviewId }, 'interview scheduled');
  // The Interviews page, its sidebar count and the candidates' round labels read the new time.
  revalidatePath('/app', 'layout');
  return { ok: true, ...(meeting.problem && { teams: meeting.problem }) };
}

/**
 * Moves a booked interview that has not started, with its round's other interviewers (AIV-P1-310), under the same checks
 * and roles. Each interviewer is emailed the updated calendar file in the same transaction; the candidate is contacted
 * only by the invitation's own confirmed send.
 */
export async function rescheduleInterview(input: unknown): Promise<ScheduleResult> {
  const parsed = rescheduleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'pastTime' };
  const { interviewId, from, scheduledAt, keepClashes } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace((ctx) =>
      getInterviews().rescheduleInterview(
        ctx,
        { interviewId, from: new Date(from), scheduledAt: new Date(scheduledAt), keepClashes: kept(keepClashes) },
        async (ids) => {
          for (const id of ids) await queueInterviewerEmail(ctx, id);
        },
      ),
    );
  } catch (error) {
    if (error instanceof InterviewError && (error.code === 'not_schedulable' || error.code === 'status_move')) {
      log.info({ area: 'interviews', 'error.code': error.code }, 'reschedule refused');
      return { ok: false, error: error.code === 'status_move' ? 'movedMeanwhile' : 'started' };
    }
    return refused(error, 'reschedule interview failed');
  }
  if (!result) forbidden();
  if (result.value.status === 'clash') return clashed(result.value.clashes);
  log.info({ area: 'interviews', interviewId }, 'interview rescheduled');
  revalidatePath('/app', 'layout');
  return { ok: true };
}
