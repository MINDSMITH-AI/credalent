'use server';

import { DbQueryError } from '@credalent/db/client';
import { log } from '@credalent/observability';
import { credalentSender } from '@credalent/notifications';
import { ForbiddenError } from '@credalent/workspaces';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getIdentity } from '@/server/auth';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { getNotifications, statusesByCause } from '@/server/notifications';
import { getWorkspaces, inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import { INTERVIEW_MINUTES } from '../domain/calendar.ts';
import { scorecardHref } from '../domain/interviews.ts';
import { reminderSchema, reminderTime, type ReminderResult } from '../domain/reminder.ts';

/**
 * "Remind me at 17:00" (AIV-P1-312): one email to the member about their own scorecard that is due, queued now and held
 * by the outbox until 17:00 today in the workspace's time zone. Submitting the scorecard before takes it back
 * (`cancelReminder`). One per scorecard (`message_scorecard_reminder_key`): asking again while it waits answers as asked,
 * and once it was sent `used`. Only its
 * interviewer, on a job they can see; anyone else gets the 403 page. Refused where sending is off. Logs ids only.
 */
export async function remindAboutScorecard(input: unknown): Promise<ReminderResult> {
  const parsed = reminderSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'failed' };
  const { interviewId } = parsed.data;
  const email = getNotifications();
  if (!email) return { ok: false, error: 'failed' };
  try {
    const result = await inActiveWorkspace(async (ctx): Promise<ReminderResult> => {
      // Authorised by the module: an interview of a job the member cannot see is not found.
      const interview = await getInterviews().getInterview(ctx, interviewId);
      if (!interview) notFound();
      if (interview.interviewerUserId !== ctx.userId) throw new ForbiddenError();
      if (interview.status !== 'scorecard_due' || !interview.scheduledAt) return { ok: false, error: 'changed' };
      // The stored status reads "due" from the start; the page, until the end, "In progress".
      const now = new Date();
      if (now.getTime() < interview.scheduledAt.getTime() + INTERVIEW_MINUTES * 60_000)
        return { ok: false, error: 'running' };
      const before = (await statusesByCause(ctx, 'scorecard-reminder', [interviewId])).get(interviewId);
      if (before) return before === 'queued' ? { ok: true } : { ok: false, error: 'used' };
      const at = reminderTime(now, await workspaceTimeZone(ctx));
      if (!at) return { ok: false, error: 'late' };
      const job = await getJobs().getJob(ctx, interview.jobId);
      const user = await getIdentity().getUser(ctx.userId, ctx);
      const workspace = await getWorkspaces().getWorkspace(ctx);
      if (!job || !user || !workspace) throw new Error('job, member or workspace not found');
      // shortcut: a scorecard submitted between the read above and this write is still reminded about once; lock the
      // interview here if anyone reports it.
      const queued = await email.notifications.queueMemberEmail(
        { tx: ctx.tx, workspaceId: ctx.workspaceId },
        ctx.userId,
        {
          template: 'scorecard-reminder',
          to: user.email,
          causedBy: interview.id,
          jobId: interview.jobId,
          sender: credalentSender(workspace.name),
          notBefore: at,
          data: {
            jobTitle: job.title,
            round: interview.round,
            scheduledAt: interview.scheduledAt,
            competencies: interview.competencyIds.length,
            link: `${email.origin}${scorecardHref(interview.id)}`,
          },
        },
      );
      return queued ? { ok: true } : { ok: false, error: 'muted' };
    });
    if (!result) forbidden();
    if (result.value.ok) log.info({ area: 'interviews', interviewId }, 'scorecard reminder queued');
    return result.value;
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    // Asked twice at once: the second one rolled back whole.
    if (error instanceof DbQueryError && error.constraint === 'message_scorecard_reminder_key') return { ok: true };
    log.error(
      { area: 'interviews', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'scorecard reminder failed',
    );
    return { ok: false, error: 'failed' };
  }
}
