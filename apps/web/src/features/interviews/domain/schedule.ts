import { MEETING_URL_MAX, PANEL_MAX } from '@credalent/interviews';
import { z } from 'zod';
import type { PickedTime } from './calendar.ts';
import type { InterviewRow } from './interviews.ts';
import type { InvitationDraft, InvitationError } from './invitation.ts';

// AIV-P2-007: giving an interview its time and interviewer from the Interviews page; the candidate's invitation is a
// separate, confirmed step (AIV-P2-090).

/** A person the dialog offers as interviewer: their user id and name. */
export type InterviewerOption = { value: string; label: string };

/** What the dialog posts; the time is the UTC instant of the date and time the person chose in their time zone. */
export const scheduleSchema = z.strictObject({
  interviewId: z.uuid(),
  scheduledAt: z.iso.datetime(),
  interviewerUserId: z.uuid(),
  /** The round's other interviewers, each with an interview of their own at the same time (AIV-P1-281). */
  panel: z.array(z.uuid()).max(PANEL_MAX).optional(),
  keepClash: z.boolean(),
  /** The call's link (AIV-P1-197); the interviews module's meetingUrlSchema decides. One past the bound so it refuses. */
  meetingUrl: z
    .string()
    .max(MEETING_URL_MAX + 1)
    .nullable()
    .optional(),
});
export type ScheduleInput = z.infer<typeof scheduleSchema>;

/** A booked interview's new time (AIV-P1-310); `from` is the time the dialog was opened on. */
export const rescheduleSchema = z.strictObject({
  interviewId: z.uuid(),
  from: z.iso.datetime(),
  scheduledAt: z.iso.datetime(),
  keepClash: z.boolean(),
});

export type ScheduleError =
  | 'pastTime'
  | 'noInterviewer'
  | 'notOnJob'
  | 'hasDraft'
  | 'changed'
  | 'failed'
  | 'linkRefused'
  | 'onPanel'
  /** A move refused (AIV-P1-310): started or ended, moved by someone else meanwhile, or the time it already has. */
  | 'started'
  | 'movedMeanwhile'
  | 'sameTime';
export type Clash = { interviewerUserId: string; at: string };
export type ScheduleResult =
  | { ok: true }
  /** `interviewerUserId`: on a move, which of the round's interviewers is not on the job. */
  | { ok: false; error: ScheduleError; interviewerUserId?: string }
  /** Each interviewer who already has an interview within the hour, at `at` (ISO); nothing was written. */
  | { ok: false; error: 'clash'; clashes: Clash[] };

/**
 * The UTC instant of a wall-clock `date` (YYYY-MM-DD) and `time` (HH:MM) in `timeZone`, or null when either is
 * missing or malformed. Two passes settle a daylight-saving offset; the Gulf has none.
 */
export function zonedToUtc(date: string, time: string, timeZone: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const wall = new Date(`${date}T${time}:00.000Z`);
  if (Number.isNaN(wall.getTime())) return null;
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  });
  const offset = (at: Date) => {
    const part = (type: string) => Number(format.formatToParts(at).find((p) => p.type === type)?.value);
    return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute')) - at.getTime();
  };
  const first = new Date(wall.getTime() - offset(wall));
  return new Date(wall.getTime() - offset(first));
}

/** The wall-clock date (YYYY-MM-DD) and time (HH:MM) of a UTC instant in `timeZone`, as the dialog's fields take them. */
export function zonedParts(iso: string, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(iso));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { date: `${part('year')}-${part('month')}-${part('day')}`, time: `${part('hour')}:${part('minute')}` };
}

/** What the dialog says before posting: an interviewer and a future time are required ("Validation" scenario). */
export function scheduleProblem(at: Date | null, interviewerUserId: string, now: Date): ScheduleError | null {
  if (!interviewerUserId) return 'noInterviewer';
  if (!at || at <= now) return 'pastTime';
  return null;
}

export type ScheduleView = {
  interviewers: InterviewerOption[];
  /** The interview the dialog is open for; null while closed. One with a time is being moved (AIV-P1-310). */
  row: InterviewRow | null;
  onOpen: (row: InterviewRow, at?: PickedTime) => void;
  /** Opens with the person still to choose among `people` (AIV-P1-311): "Schedule interview", or an empty time. */
  onPick: (people: InterviewRow[], at?: PickedTime) => void;
  /** The people to choose from, while the dialog was opened that way; null otherwise. */
  people: InterviewRow[] | null;
  onPersonChange: (interviewId: string) => void;
  /** "Send invitation" on a booked interview (AIV-P1-311): straight to the candidate's preview, with no time to save. */
  onInvite: (row: InterviewRow) => void;
  inviting: boolean;
  onClose: () => void;
  date: string;
  onDateChange: (date: string) => void;
  time: string;
  onTimeChange: (time: string) => void;
  timeZone: string;
  interviewerUserId: string;
  onInterviewerChange: (userId: string) => void;
  /** The round's other interviewers (AIV-P1-281): ticked people besides `interviewerUserId`. */
  panel: string[];
  onPanelToggle: (userId: string) => void;
  /** The optional meeting link (AIV-P1-197). */
  meetingUrl: string;
  onMeetingUrlChange: (url: string) => void;
  error: ScheduleError | null;
  /** On a move refused with `notOnJob`: which of the round's interviewers. */
  notOnJob: string | null;
  /** Each clashing interviewer and the time of their other interview (ISO), while the clash warning shows. */
  clashes: Clash[];
  pending: boolean;
  /** Posts the dialog; `keepClash` after the person chose "Keep this time". */
  onSave: (keepClash?: boolean) => Promise<void>;
  /** A schedule or a move saved since the page loaded, or its invitation `sent`: the success line shows. */
  done: 'scheduled' | 'moved' | 'sent' | 'linked' | null;
  /** How many interviewers the open dialog books or moves, or the last one did: each is emailed. */
  interviewerCount: number;
  /** Whether email can be sent here (OUTBOUND): the dialog then offers the candidate's invitation after saving. */
  canInvite: boolean;
  /** Where email is off, whether a link and its text can be made to copy (needs the email key and public origin). */
  canCopy: boolean;
  /** The candidate's invitation preview, once the time is saved where email can be sent (AIV-P2-090). */
  invitation: InvitationDraft | null;
  /** Why the last "Send invitation" sent nothing. */
  invitationError: InvitationError | null;
  /** The link and invitation text just created, where email is off (AIV-P1-307); held in this state only, shown once. */
  created: { url: string; text: string; name: string | null } | null;
  /** Which "Copy" was pressed last, or that it could not copy. */
  copied: 'link' | 'message' | 'failed' | null;
  onCopy: (what: 'link' | 'message') => Promise<void>;
  /** "Send invitation", or "Create link" where email is off: resolves false when it was refused (`invitationError`). */
  onSendInvitation: () => Promise<boolean>;
  /** "Not now": the interview stays scheduled; nothing is sent. */
  onNotNow: () => void;
};
