// An interview tests specific evidence: one candidate's application on one job, one round, one interviewer, and the
// competencies of the job's approved rubric it must investigate (AIV-P2-001).
import { ForbiddenError } from '@credalent/workspaces';
import type { MeetingTool } from './meetingLink.ts';
import type { RoundFormat } from './roundPlan.ts';

/**
 * `to_schedule` is an interview with no time yet (owner decision, 24 Nov 2026: the pilot does not schedule).
 * `scorecard_due` is computed from `scheduled` once its time passes (`effectiveStatus`), never written by a timer.
 */
export const STATUSES = ['to_schedule', 'scheduled', 'in_progress', 'scorecard_due', 'completed', 'cancelled'] as const;
export type InterviewStatus = (typeof STATUSES)[number];

const MOVES: Record<InterviewStatus, readonly InterviewStatus[]> = {
  // An unscheduled interview can still be held: the pilot records results without scheduling (#121 adds times), so its
  // scorecard can be submitted straight from it (AIV-P2-006).
  to_schedule: ['scheduled', 'in_progress', 'completed', 'cancelled'],
  scheduled: ['in_progress', 'scorecard_due', 'cancelled'],
  scorecard_due: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['completed'],
  completed: [],
  cancelled: [],
};

export const canMove = (from: InterviewStatus, to: InterviewStatus) => MOVES[from].includes(to);

/** The interviewers a round may have besides its first (AIV-P1-281), and the longest reason for a panel change. */
export const PANEL_MAX = 5;
export const PANEL_REASON_MAX = 500;

/** Listed under "Ongoing"; `completed` and `cancelled` each have a list of their own. */
export const ONGOING: readonly InterviewStatus[] = ['to_schedule', 'scheduled', 'in_progress', 'scorecard_due'];

export type Interview = {
  id: string;
  workspaceId: string;
  applicationId: string;
  jobId: string;
  candidateId: string;
  /** The round's number on the job's plan (AIV-P2-095), from 1. */
  round: number;
  /** The round's name and format copied from the plan when planned; null for one planned before plans existed. */
  roundName: string | null;
  roundFormat: RoundFormat | null;
  interviewerUserId: string;
  /** Null while `to_schedule`. */
  scheduledAt: Date | null;
  status: InterviewStatus;
  /** The approved rubric version the competencies come from. */
  rubricVersionId: string;
  competencyIds: string[];
  /** The call's Teams, Google Meet or Zoom link (AIV-P1-197); null with none. Never logged. */
  meetingUrl: string | null;
  /** How many times its booked time was moved (AIV-P1-310): the calendar file's SEQUENCE, and part of the slot's email id. */
  timesMoved: number;
  createdBy: string;
  createdAt: Date;
};

/**
 * An interview as a member reads it: the status to show now, and the meeting link only for whoever may change it or
 * holds the interview; anyone else learns only which tool is saved (`meetingTool`).
 */
export type InterviewView = Interview & {
  meetingTool: MeetingTool | null;
  /** Its scorecard is in but its scheduled time has not come (`submittedEarly`): shown as scheduled, not completed. */
  scorecardEarly: boolean;
};

/**
 * A scorecard submitted before the interview's scheduled start (AIV-P1-487, "Start interview" early): the interview
 * has not happened yet, so it is not completed until its time has passed.
 */
export const submittedEarly = ({ status, scheduledAt }: Pick<Interview, 'status' | 'scheduledAt'>, now: Date) =>
  status === 'completed' && !!scheduledAt && scheduledAt > now;

/**
 * The status to show at `now`: a scheduled interview whose time has passed with nobody starting it has its scorecard
 * due. One a person started stays in progress until its scorecard is submitted (AIV-P2-006). One scored before its
 * time still reads scheduled until then (`submittedEarly`).
 */
export const effectiveStatus = (interview: Pick<Interview, 'status' | 'scheduledAt'>, now: Date): InterviewStatus =>
  submittedEarly(interview, now)
    ? 'scheduled'
    : interview.status === 'scheduled' && interview.scheduledAt && interview.scheduledAt <= now
      ? 'scorecard_due'
      : interview.status;

const calendarDay = (at: Date, timeZone: string) =>
  Date.parse(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at),
  );

/** How long an interview is taken to hold its interviewer, for the clash warning (AIV-P2-007). */
const INTERVIEW_MINUTES = 60;

/**
 * The times, each once, of the same interviewer's other interviews that overlap one starting at `at` (each held for
 * `INTERVIEW_MINUTES`). `others` are that interviewer's other scheduled or running interviews.
 */
export function clashingAt(at: Date, others: Pick<Interview, 'scheduledAt'>[]): Date[] {
  const hold = INTERVIEW_MINUTES * 60_000;
  const times = others.flatMap(({ scheduledAt }) =>
    scheduledAt && Math.abs(scheduledAt.getTime() - at.getTime()) < hold ? [scheduledAt] : [],
  );
  // shortcut: two of them at the same instant are one clash, so a second one booked at a time already kept is not warned
  // of again; compare interview ids when that is seen.
  return times.filter((time, i) => times.findIndex((other) => other.getTime() === time.getTime()) === i);
}

/** An interviewer's other interview, at `clashAt`, within the hour of the time asked for. */
export type Clash = { interviewerUserId: string; clashAt: Date };

/** The most clashes one "Keep this time" answers. */
export const KEPT_CLASHES_MAX = 100;

/** Whether each clash is one the person saw and chose to keep (AIV-P1-313): one that appeared since is not. */
export const allKept = (clashes: Clash[], kept: Clash[]) =>
  clashes.every((clash) =>
    kept.some(
      (seen) =>
        seen.interviewerUserId === clash.interviewerUserId && seen.clashAt.getTime() === clash.clashAt.getTime(),
    ),
  );

export const DAY_MS = 86_400_000;

/** Whole calendar days in the viewer's time zone from the interview's day to today: "Overdue by 2 days". */
export const scorecardDueDays = (scheduledAt: Date, now: Date, timeZone: string) =>
  Math.max(0, Math.round((calendarDay(now, timeZone) - calendarDay(scheduledAt, timeZone)) / DAY_MS));

/**
 * The day after the interview's time (1, 2, …) whose overdue-scorecard reminder is due at `now` (AIV-P2-008), or null:
 * the scorecard is still open (due or in progress), a whole day or more has passed, that day was not reminded yet
 * (`remindedDay`), and it is within the workspace's `max` reminders, so at most `max` and at most one a day. A day the
 * worker missed is not caught up.
 */
export function reminderDay(
  interview: Pick<Interview, 'status' | 'scheduledAt'>,
  remindedDay: number,
  now: Date,
  max: number,
): number | null {
  const status = effectiveStatus(interview, now);
  if (!interview.scheduledAt || (status !== 'scorecard_due' && status !== 'in_progress')) return null;
  const day = Math.floor((now.getTime() - interview.scheduledAt.getTime()) / DAY_MS);
  return day >= 1 && day > remindedDay && day <= max ? day : null;
}

const MESSAGES = {
  application_not_found: 'Application not found',
  job_not_found: 'Job not found',
  interview_not_found: 'Interview not found',
  rubric_not_approved: "Approve the job's rubric before planning interviews.",
  competency_not_in_rubric: "This competency is not in the job's approved rubric",
  // Round plans (AIV-P2-095).
  round_not_in_plan: "This round is not in the job's interview plan.",
  round_in_use: 'A round that already has interviews cannot be removed from the plan.',
  next_round_planned: 'The next round is already planned for this candidate.',
  interviewer_not_on_job: 'The interviewer must be an active member who can see this job.',
  // The meeting link (AIV-P1-197).
  interview_ended: 'This interview has ended.',
  status_move: 'This interview cannot move to that status.',
  // Scheduling (AIV-P2-007).
  time_in_past: 'Choose a future time',
  same_time: 'This is the time it already has. Choose another.',
  // The candidate picks the time (AIV-P1-312).
  not_interviewing: 'The job is closed, or this candidate is no longer in it.',
  not_schedulable: 'This interview already has a time, or has started or ended.',
  interviewer_has_draft:
    'The current interviewer has a scorecard draft. Keep them as interviewer, or ask them to clear it.',
  scorecard_closed: 'This interview is cancelled, so its scorecard cannot change.',
  // The page was opened before the interview went to someone else (AIV-P2-213).
  interviewer_changed: 'This interview has a new interviewer.',
  // Panels (AIV-P1-281).
  already_on_panel: 'This person is already an interviewer in this round.',
  panel_last: 'This is the only interviewer left in the round.',
  pending_not_found: 'This guest is no longer waiting on this round.',
  competency_not_in_interview: 'This competency is not in the scoring guide of this interview.',
  // The scorecard submit (AIV-P2-006).
  scorecard_submitted: 'Already submitted',
  scorecard_incomplete:
    'Rate at least one competency or mark its questions as not tested, and write what you saw or heard for each rating but Not shown.',
  not_synthetic: 'Only a synthetic demo workspace can be purged.',
  // The meeting summary (AIV-P1-115).
  summary_empty: 'Paste the meeting summary first.',
  summary_too_long: 'Shorten the summary to 60,000 characters or fewer.',
  summary_not_found: 'Meeting summary not found',
  summary_pending: 'Fill the scorecard from the earlier summary, or decline it, first.',
  competency_rated: 'The interviewer has already rated this competency, so a summary does not fill it.',
  summary_decided: 'This summary is not waiting for a decision.',
  proposal_not_found: 'This summary does not cover that competency.',
  interview_not_held: 'This interview has not been held.',
  not_assessed: 'The candidate has no assessment to change yet.',
  // The transcript by speaker (AIV-P2-099).
  // Said of a no and of no answer alike, so true of both.
  no_transcription_consent: 'The candidate has not agreed to transcription. Notes only.',
  transcript_empty: 'The transcript has no lines to keep.',
  transcript_too_long: 'Shorten the transcript to 60,000 characters or fewer.',
  transcript_invalid: 'The transcript could not be read.',
  // Its analysis (AIV-P2-101).
  transcript_not_found: 'Keep the transcript first.',
  transcript_purged: 'Transcript deleted after 30 days',
  preview_changed: 'The assessment changed since this preview. Preview the change again.',
  // The live task (AIV-P2-055).
  task_not_started: 'Start the interview before revealing a task.',
  task_open: 'Close the open task before sending another.',
  task_not_found: 'This task is not in the guide or the library for this interview.',
  task_closed: 'This task is no longer open.',
  no_task_consent: 'The candidate did not agree to live tasks.',
  // No answer is not a refusal (AIV-P1-784).
  task_consent_unanswered: 'The candidate has not been asked about live tasks yet, or has not answered.',
  // Sending it to the candidate's interview page (AIV-P2-102).
  page_not_open: "The candidate's interview page is not open.",
  warm_up_only: 'A multiple-choice warm-up cannot be the only task on a competency.',
  // Its variants (AIV-P2-056).
  variant_failed: 'Could not make a variant. Use the original or try again.',
  variant_duplicate: 'Could not make a different variant. Edit the task or use the original.',
  // The interviewer's own task (AIV-P1-784).
  own_task_invalid: 'This task is too long, or asks for something personal.',
  variant_invalid: 'This variant cannot be revealed. Make another or use the original.',
} as const;

export type InterviewErrorCode = keyof typeof MESSAGES;

/** A refused interview operation. The message never repeats the refused value (AGENTS.md 1.2). */
export class InterviewError extends Error {
  readonly code: InterviewErrorCode;
  /** Who it is about, when a round of several is refused for one of them (`interviewer_not_on_job` on a move). */
  readonly interviewerUserId: string | undefined;
  constructor(code: InterviewErrorCode, interviewerUserId?: string) {
    super(MESSAGES[code]);
    this.name = 'InterviewError';
    this.code = code;
    this.interviewerUserId = interviewerUserId;
  }
}

/**
 * Refused because the member no longer reaches the job of the scorecard their own page shows (AIV-P1-710). A
 * `ForbiddenError`, so every caller that does not tell them apart answers 403.
 */
export class JobOutOfReachError extends ForbiddenError {}
