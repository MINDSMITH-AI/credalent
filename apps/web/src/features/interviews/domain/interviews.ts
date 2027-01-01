import type { TimeRange } from '@credalent/decisions';
import {
  PANEL_REASON_MAX,
  type GuideStatus,
  type InterviewStatus,
  type MeetingTool,
  type RoundFormat,
} from '@credalent/interviews';
import type { WorkWeek } from '@credalent/workspaces';
import { z } from 'zod';
import type { ConsentView } from '@/features/interview-consent';
import type { InterviewerOption } from './schedule.ts';
import type { ReminderState } from './reminder.ts';
import type { OfferState } from './timeOffer.ts';

/** One row of the Interviews list (AIV-P2-002): names for people to read, joined on the server from opaque ids. */
export type InterviewRow = {
  id: string;
  /** The origin token the page stamps on its rows, so the scorecard returns here (AIV-P1-710). */
  from?: string;
  /** Null: the person has no name yet. */
  candidate: string | null;
  job: string;
  round: number;
  /** The plan's name for the round (AIV-P2-095); null reads "Round N". */
  roundName: string | null;
  /** The plan's format for the round (AIV-P2-095); null for an interview planned before plans existed. */
  roundFormat?: RoundFormat | null;
  /** Their title in the workspace, else their name; null for the signed-in member, shown as "You". */
  interviewer: string | null;
  /** The interviewer's opaque user id, which the Schedule dialog starts from (AIV-P2-007). */
  interviewerUserId: string;
  /** ISO time; null while the interview has no time. */
  scheduledAt: string | null;
  /** On the viewer's calendar day: "Today, 14:00". */
  today: boolean;
  status: InterviewStatus;
  /** Whole calendar days since the interview, while its scorecard is due. */
  dueDays: number | null;
  competencies: string[];
  /**
   * The round after a completed one on the job's plan, which a member who plans interviews may plan (AIV-P2-096): its
   * number and name (null: "Round N"). Null when the plan has no further round, one is already planned, or the
   * member cannot plan interviews.
   */
  nextRound: { round: number; name: string | null } | null;
  /** The interview guide's status (AIV-P2-003): null before the worker stored one; read for ongoing rows only. */
  guide: GuideStatus | null;
  /**
   * The call's meeting link (AIV-P1-197): for admins, recruiters and the interviewer; null for anyone else, who reads
   * only which tool is saved (`meetingTool`), and with none.
   */
  meetingUrl: string | null;
  meetingTool: MeetingTool | null;
  /** The application and job the interview is of: whether its next round is planned, and on which plan. */
  applicationId: string;
  jobId: string;
  /** The person's opaque id: one person with interviews on two jobs is counted once. */
  candidateId: string;
  /** Its booked time was moved (AIV-P1-310): an invitation sent before shows the old one. */
  moved: boolean;
  /** Cancelled because its interviewer is not taking part, while others interview in the round (AIV-P1-281). */
  withdrawn: boolean;
  /** ISO time the interview was planned: "Planned 5 Dec". */
  plannedAt: string;
  /**
   * The evidence score on the job (backed, and "up to" if claims hold), for who may see scores: admins, recruiters and
   * hiring owners. Null for an interviewer, before an assessment, and where it is not read (a job's own tab).
   */
  match: { backed: number; upTo: number } | null;
  /** The client's name when this interviewer is the job's hiring owner there ("from Falcon Pay"); null otherwise. */
  client: string | null;
  /**
   * A round with several interviewers (AIV-P1-281): how many of its interviews have their scorecard in, of those not
   * cancelled ("not taking part"); null for a round of one, and for an interviewer, who sees only their own.
   */
  panel: { submitted: number; of: number } | null;
  /**
   * Guests put on this round who have not accepted their invitation yet (AIV-P1-486), by invitation and name, for admins and recruiters
   * on a booked interview; missing or empty otherwise. They count in no scorecard total until they accept.
   */
  guestsWaiting?: WaitingGuest[];
  /** Its scorecard is in before its scheduled time (AIV-P1-487): status `scheduled`, shown as such, with no actions. */
  early?: true;
  /**
   * The hiring owner said on the shortlist link they will join (AIV-P1-282), for admins and recruiters on an interview
   * not scheduled yet: the client's name, the job's hiring owner to pre-add to the panel (null with none), and the times
   * that suit them. Null otherwise.
   */
  ownerJoin: { client: string; userId: string | null; times: TimeRange[] } | null;
  /** What the candidate agreed to (AIV-P1-200), for ongoing booked interviews; null: no answer, counts as no; undefined: not visible. Display only: never read for a hiring decision (consent-not-assessed). */
  consent?: ConsentView | null;
  /**
   * An interview page link is open for it (AIV-P1-307): "Link created, not emailed", read only where Credalent sends no
   * email, for admins and recruiters; missing or false otherwise.
   */
  linkOpen?: boolean;
};

/** Each row's round progress among `among` (ongoing and completed; cancelled ones are not listed): `panel`. */
export const withPanels = <R extends InterviewRow>(rows: R[], among: InterviewRow[]): R[] =>
  rows.map((row) => {
    const round = among.filter((r) => r.applicationId === row.applicationId && r.round === row.round);
    // A scorecard in before its interview's time counts, though the row reads scheduled (AIV-P1-487).
    const submitted = round.filter((r) => r.status === 'completed' || r.early).length;
    return { ...row, panel: round.length > 1 ? { submitted, of: round.length } : null };
  });

export { PANEL_REASON_MAX };
/**
 * A panel change (AIV-P1-281): with `interviewerUserId`, add them to the interview's round; without, the interview's
 * interviewer is not taking part. The dialog checks it before Confirm; the server action again.
 */
export const panelChangeSchema = z
  .strictObject({
    interviewId: z.uuid(),
    interviewerUserId: z.uuid().optional(),
    /** A guest who has not accepted yet (AIV-P1-486), instead of `interviewerUserId`. */
    invitationId: z.uuid().optional(),
    /** A guest who has not accepted yet is taken off the round (AIV-P1-E19). */
    removeInvitationId: z.uuid().optional(),
    reason: z.string().trim().min(1).max(PANEL_REASON_MAX),
  })
  .refine((input) => !(input.removeInvitationId && (input.invitationId || input.interviewerUserId)), {
    path: ['removeInvitationId'],
  });
export type WaitingGuest = { invitationId: string; name: string };
export type PanelError = 'onPanel' | 'notOnJob' | 'changed' | 'panelLast' | 'failed';
export type PanelChangeResult = { ok: true } | { ok: false; error: PanelError };

/**
 * "Add interviewer", "Not taking part" or, for a guest who has not accepted yet, "Remove" on one row of a round
 * (AIV-P1-281, AIV-P1-E19); the controller builds it.
 */
export type PanelView = {
  row: InterviewRow | null;
  mode: 'add' | 'withdraw' | 'removeGuest';
  /** `guest` names the waiting guest for 'removeGuest'. */
  onOpen: (row: InterviewRow, mode: 'add' | 'withdraw' | 'removeGuest', guest?: WaitingGuest) => void;
  guest: WaitingGuest | null;
  onClose: () => void;
  interviewerUserId: string;
  onInterviewerChange: (userId: string) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  /** Rejects when nothing changed, so the card says why. */
  onConfirm: () => Promise<void>;
  error: PanelError | null;
};

export const VIEWS = ['ongoing', 'completed', 'cancelled'] as const;
export type InterviewView = (typeof VIEWS)[number];
export const parseView = (value: unknown): InterviewView => VIEWS.find((view) => view === value) ?? 'ongoing';

/** "Start interview": the controller hook builds it and the list only renders it. */
export type StartView = { pending: boolean; onStart: (interviewId: string, from?: string) => void };

/** What "Plan the next round" did, as the list says it (AIV-P2-096). */
export type PlanNextOutcome =
  'planned' | 'next_round_planned' | 'round_not_in_plan' | 'rubric_not_approved' | 'refused';

/**
 * The round offered after a held one on the scorecard and the profile (`nextRoundOffer`, AIV-P1-784): the held interview
 * to plan it from, the round held, and the next one's number and name (null: "Round N").
 */
export type NextRoundOffer = { interviewId: string; after: number; round: number; name: string | null };

/** "Plan the next round" (AIV-P2-096): the controller hook builds it and the list only renders it. */
export type PlanNextView = {
  pending: boolean;
  /** The last one's outcome; null before any. */
  outcome: PlanNextOutcome | null;
  /** The interview `outcome` is about. */
  interviewId: string | null;
  onPlan: (interviewId: string) => void;
};

/** Off the job, or decided against: no round to offer. */
const NO_ROUND: readonly string[] = ['not_advanced', 'withdrawn', 'removed', 'in_pool'];
/** Whether another round may still be offered to an application: one rule for the list, the scorecard and the profile. */
// SAFETY: mutation check: ignored `hired` -> person-status.test.ts "every page reads the hire" failed ("next round").
export const mayMeetAgain = (stage: string, hired: boolean) => !hired && !NO_ROUND.includes(stage);

/**
 * Each completed row's next round on its job's plan (`plans`, round names by job), unless the same application has an
 * interview in that round or a later one among `rows` (ongoing and completed: a cancelled one plans nothing), or is not
 * among `open`: hired, decided against or off the job (`mayMeetAgain`).
 */
export function withNextRounds(
  completed: InterviewRow[],
  rows: InterviewRow[],
  plans: Map<string, (string | null)[]>,
  open: ReadonlySet<string>,
) {
  return completed.map((row) => {
    const plan = plans.get(row.jobId);
    const planned = rows.some((r) => r.applicationId === row.applicationId && r.round > row.round);
    const next = row.round + 1;
    return {
      ...row,
      nextRound:
        plan && next <= plan.length && !planned && open.has(row.applicationId)
          ? { round: next, name: plan[next - 1] ?? null }
          : null,
    };
  });
}

export type InterviewsData = Record<InterviewView, InterviewRow[]> & {
  /** ISO time the page was read at, which the calendar draws by until the browser's own clock takes over. */
  now: string;
  /** The signed-in member's id: whose scorecards `scorecardDue` counts. */
  viewerId: string;
  /** How many people and jobs the completed interviews cover, for the summary line. */
  people: number;
  jobs: number;
  /** Who may be chosen as interviewer, for admins and recruiters; null for members who cannot schedule (AIV-P2-007). */
  interviewers: InterviewerOption[] | null;
  /** Times offered to candidates to choose from, by interview id (AIV-P1-312); none for members who cannot schedule. */
  timeOffers: Record<string, OfferState>;
  /** The member's own scorecards they already asked a reminder for (AIV-P1-312), by interview id. */
  reminded: Record<string, ReminderState>;
  /** Email can be sent here (OUTBOUND, AIV-P1-165), so a saved time offers the candidate's invitation (AIV-P2-090). */
  canInvite: boolean;
  /** The days the calendar draws (AIV-P1-354): the workspace's work week. */
  workWeek: WorkWeek;
  /** Where email is off, a link and the invitation text can be made to copy (AIV-P1-307). */
  canCopy: boolean;
  /** The member's own Microsoft Teams is connected, so a video round can be given a meeting (AIV-P1-198). */
  createsTeams?: boolean;
};

/** The scorecard page of one interview (AIV-P2-004); `from` is the origin token the page opened it from (AIV-P1-710). */
export const scorecardHref = (interviewId: string, from?: string) =>
  `/app/interviews/${interviewId}${from ? `?from=${from}` : ''}`;

export type RowAction =
  | { kind: 'openScorecard'; href: string }
  /** No time yet: admins and recruiters schedule it (AIV-P2-007). */
  | { kind: 'schedule' }
  | { kind: 'scorecardDue'; days: number; href: string }
  /** A scheduled interview's guide (AIV-P2-003): ready (questions, or "No open gaps"), could not be generated, or none yet. */
  | { kind: 'guideReady'; href: string }
  | { kind: 'guideFailed'; href: string }
  | { kind: 'noGuide' }
  | null;

/**
 * What the Action column offers for a row beside "Start interview" (`startable`): Schedule while there is no time (for
 * those who may), the scorecard once the interview has started or its time has passed, nothing once completed.
 */
export function rowAction(
  {
    id,
    from,
    status,
    dueDays,
    guide,
  }: Pick<InterviewRow, 'id' | 'status' | 'dueDays'> & {
    guide?: InterviewRow['guide'];
    from?: string;
  },
  canSchedule = false,
): RowAction {
  if (status === 'to_schedule') return canSchedule ? { kind: 'schedule' } : null;
  if (status === 'in_progress') return { kind: 'openScorecard', href: scorecardHref(id, from) };
  // A scheduled interview whose time has passed reads as due, so this is how its scorecard is reached.
  if (status === 'scorecard_due') return { kind: 'scorecardDue', days: dueDays ?? 0, href: scorecardHref(id, from) };
  // "Guide ready" opens the guide on the scorecard page; claimed only once one is stored (AGENTS.md 1.6).
  if (status === 'scheduled' && guide === 'failed') return { kind: 'guideFailed', href: scorecardHref(id, from) };
  if (status === 'scheduled' && guide) return { kind: 'guideReady', href: scorecardHref(id, from) };
  if (status === 'scheduled') return { kind: 'noGuide' };
  return null;
}

/**
 * Whether the row offers "Start interview" (AIV-P1-165 §12), which marks the interview started and opens its
 * scorecard: an interview that has not started, for its interviewer (`interviewer` null: the signed-in member) or a
 * member who plans interviews (admins and recruiters). The interviews module decides again when it starts.
 */
export const startable = ({ status, interviewer }: Pick<InterviewRow, 'status' | 'interviewer'>, canSchedule = false) =>
  (status === 'to_schedule' || status === 'scheduled') && (canSchedule || interviewer === null);

/**
 * AIV-P1-489: a scorecard is due when the interview's time has passed (`scorecard_due`), whoever holds it of those the
 * viewer may see, or the viewer started theirs with no time (`in_progress`, untimed). One running at its time is "Up
 * next", not due. One rule for the sidebar, the job cards and Interviews; My desk passes only the viewer's own.
 */
export const scorecardDue = (
  interview: { status: InterviewStatus; interviewerUserId: string; scheduledAt: string | null | Date },
  userId: string,
): boolean =>
  interview.status === 'scorecard_due' ||
  (interview.status === 'in_progress' && !interview.scheduledAt && interview.interviewerUserId === userId);

// The Interviews artboard's order: what is under way, then what is coming, then scorecards overdue, then no time yet.
const ORDER: InterviewStatus[] = ['in_progress', 'scheduled', 'scorecard_due', 'to_schedule'];

/** Ongoing rows in the artboard's order. Within a status they keep the order they came in: soonest first. */
export const inListOrder = (rows: InterviewRow[]) =>
  rows.toSorted((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));

/** Whether two instants fall on the same calendar day in `timeZone`. */
export function sameDay(a: Date, b: Date, timeZone: string) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' });
  return day.format(a) === day.format(b);
}

/** A row whose scorecard links carry the origin token of the page that lists it (AIV-P1-710). */
export const stampRow = <R extends InterviewRow>(row: R, from: string): R => ({ ...row, from });
