import type { Tx } from '@credalent/db';
import type { JobResource } from '@credalent/workspaces';
import { DAY_MS, reminderDay, type Interview } from '../domain/interview.ts';

export type ReminderStore = {
  /**
   * The interviews stored scheduled, in progress or due whose time is after `from` and no later than `to`, with the day
   * each was last reminded, locked until commit; one another transaction holds is skipped.
   */
  listOpen(workspaceId: string, from: Date, to: Date): Promise<(Interview & { scorecardRemindedDay: number })[]>;
  markReminded(workspaceId: string, interviewId: string, day: number): Promise<void>;
};

export type ReminderPorts = {
  storeFor(tx: Tx): ReminderStore;
  /** The workspace's `scorecardReminderMax` setting (the workspaces module). */
  maxReminders(tx: Tx, workspaceId: string): Promise<number>;
  /** The job as the system reads it (the jobs module), or null. */
  readJob(tx: Tx, workspaceId: string, jobId: string): Promise<{ stage: string; clientId: string | null } | null>;
  /** Whether the member is still active and may see the job (the workspaces module). */
  canInterview(tx: Tx, workspaceId: string, userId: string, job: JobResource): Promise<boolean>;
  /** Queues the reminder sealed with the interviewer's booking email; false when there is none to follow. */
  queueReminder(tx: Tx, workspaceId: string, interview: Interview): Promise<boolean>;
  now(): Date;
};

/**
 * One pass of the overdue-scorecard reminders in one workspace's transaction (AIV-P2-008): each interview whose
 * scorecard is still open a day or more after its time is reminded once that day, up to the workspace's maximum, and
 * marked. The interviews are locked as they are read, so a second pass at the same moment reminds none of them again.
 * Returns how many were reminded.
 */
export async function remindOverdue(p: ReminderPorts, tx: Tx, workspaceId: string): Promise<number> {
  const max = await p.maxReminders(tx, workspaceId);
  if (max === 0) return 0;
  const now = p.now();
  const store = p.storeFor(tx);
  let reminded = 0;
  // Only interviews that may still have a reminder due: a day to `max` days after their time.
  const from = new Date(now.getTime() - (max + 1) * DAY_MS);
  for (const interview of await store.listOpen(workspaceId, from, new Date(now.getTime() - DAY_MS))) {
    const day = reminderDay(interview, interview.scorecardRemindedDay, now, max);
    if (day === null) continue;
    // SAFETY: nobody who left the workspace or lost the job is emailed about it, nor anyone about a closed job.
    const job = await p.readJob(tx, workspaceId, interview.jobId);
    if (!job || job.stage === 'closed') continue;
    const resource = { jobId: interview.jobId, clientId: job.clientId };
    if (!(await p.canInterview(tx, workspaceId, interview.interviewerUserId, resource))) continue;
    // shortcut: an interview booked before AIV-P2-008, or while sending was off, has no sealed reminder and is never
    // reminded; reminders go at the interview's clock time (a weekend too) and while the application stands withdrawn.
    // Render reminders in the worker, or seal them again on a resend, if a pilot recruiter misses one.
    if (!(await p.queueReminder(tx, workspaceId, interview))) continue;
    await store.markReminded(workspaceId, interview.id, day);
    reminded++;
  }
  return reminded;
}
