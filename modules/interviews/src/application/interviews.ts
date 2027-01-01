import type { Tx } from '@credalent/db';
import {
  isAdmin,
  ForbiddenError,
  JOB_SCOPED_ROLES,
  JOBS_IN_REACH,
  missingJobRecord,
  type Action,
  type JobResource,
  type WorkspaceContext,
} from '@credalent/workspaces';
import { z } from 'zod';
import {
  allKept,
  canMove,
  effectiveStatus,
  submittedEarly,
  InterviewError,
  JobOutOfReachError,
  KEPT_CLASHES_MAX,
  ONGOING,
  PANEL_MAX,
  PANEL_REASON_MAX,
  type Clash,
  type Interview,
  type InterviewStatus,
  type InterviewView,
} from '../domain/interview.ts';
import { meetingToolOf, meetingUrlSchema, type MeetingTool } from '../domain/meetingLink.ts';
import { BUILT_IN_PLAN, MAX_ROUNDS, roundCompetencies, roundPlanSchema, type RoundPlan } from '../domain/roundPlan.ts';
import {
  assessedRatings,
  scorecardCompetencyIds,
  scorecardDraftSchema,
  type Recommendation,
  type ScorecardDraft,
  type ScorecardRatings,
} from '../domain/scorecard.ts';
import { slotRules } from './slot.ts';

/** The order several rounds are held in, wherever one transaction holds more than one (README, "One lock order"). */
export const byRound = (
  a: { applicationId: string; round: number },
  b: { applicationId: string; round: number },
): number => a.applicationId.localeCompare(b.applicationId) || a.round - b.round;

/** The store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type InterviewStore = {
  insert(interview: Interview): Promise<void>;
  find(workspaceId: string, interviewId: string): Promise<Interview | null>;
  /** The times of other candidates' interviews on the same meeting link, cancelled ones too (AIV-P2-100). */
  othersOnLink(workspaceId: string, meetingUrl: string, candidateId: string): Promise<Date[]>;
  /**
   * The booked interviews (scheduled or in progress) of one interviewer, or of all, on every job whatever the caller's
   * job scope (AIV-P1-410): for the clash check only.
   */
  bookings(
    workspaceId: string,
    interviewerUserId?: string,
    /** The caller's scope is already every job: skip the switch. */
    seesEveryJob?: boolean,
  ): Promise<Pick<Interview, 'id' | 'interviewerUserId' | 'scheduledAt'>[]>;
  /** Moves the stored status only while it is still `from`, so two concurrent moves cannot both apply. */
  moveStatus(workspaceId: string, interviewId: string, from: InterviewStatus, to: InterviewStatus): Promise<boolean>;
  /**
   * Sets the time and interviewer while the stored status is still `from` (so a concurrent start or cancel wins), and
   * makes it `scheduled`.
   */
  schedule(
    workspaceId: string,
    interviewId: string,
    from: InterviewStatus,
    scheduledAt: Date,
    interviewerUserId: string,
  ): Promise<boolean>;
  /**
   * Holds each interviewer's bookings until commit: whoever books them next waits, then sees this one (AIV-P1-312), so a
   * clash check and the write after it are one step. After every round, in one call: the module README, "One lock order".
   */
  lockInterviewers(workspaceId: string, userIds: readonly string[]): Promise<void>;
  /** Moves a `scheduled` interview's time while it is still `from`, so a start, a cancel or another move meanwhile wins. */
  move(workspaceId: string, interviewId: string, from: Date, to: Date): Promise<boolean>;
  /** Gives an interview that has not ended to `to` while `from` still holds it (AIV-P2-213). */
  setInterviewer(workspaceId: string, interviewId: string, from: string, to: string): Promise<boolean>;
  /** Sets or clears the meeting link while the stored status is still `from` (an end meanwhile wins). */
  setMeetingUrl(workspaceId: string, interviewId: string, from: InterviewStatus, url: string | null): Promise<boolean>;
  /** Revokes the candidate page links (AIV-P1-199) of interviews that were moved, cancelled or scored; the open ones only. */
  closeLinks(workspaceId: string, interviewIds: readonly string[], at: Date): Promise<void>;
  /** Points the open candidate page links (AIV-P1-199) of interview `from` at interview `to`, of the same round. */
  moveLinks(workspaceId: string, from: string, to: string): Promise<void>;
  /** Interviews with a stored status in `statuses`, soonest first and those with no time last; one interviewer's if given. */
  list(
    workspaceId: string,
    statuses: readonly InterviewStatus[],
    interviewerUserId?: string,
    /** Reads the completed ones by their time: `early` those whose scorecard came before their start, else the others. */
    scored?: { now: Date; early: boolean },
  ): Promise<Interview[]>;
  findDraft(workspaceId: string, interviewId: string): Promise<ScorecardDraft | null>;
  /** The scorecard drafts of these interviews, by interview id; one with none is absent. */
  listDrafts(workspaceId: string, interviewIds: readonly string[]): Promise<Map<string, ScorecardDraft>>;
  /** The job's completed interviews' recommendations, from their submitted scorecards (AIV-P1-471). */
  submittedRecommendations(
    workspaceId: string,
    jobId: string,
    /** Only this candidate's interviews (AIV-P1-499: the pack summary reads one member's). */
    candidateId?: string,
  ): Promise<{ interviewId: string; round: number; recommendation: Recommendation; scheduledAt: Date | null }[]>;
  /** Deletes the interview's draft; false when there was none. */
  deleteDraft(workspaceId: string, interviewId: string): Promise<boolean>;
  /** Stores the interview's one draft, replacing an earlier one. */
  saveDraft(
    row: ScorecardDraft & { workspaceId: string; interviewId: string; updatedBy: string; updatedAt: Date },
  ): Promise<void>;
  /** The job's stored round plan, or with `jobId` null the workspace default; null when none is stored. */
  findPlan(workspaceId: string, jobId: string | null): Promise<RoundPlan | null>;
  /** Stores the job's plan, or the workspace default, replacing an earlier one. */
  savePlan(row: {
    id: string;
    workspaceId: string;
    jobId: string | null;
    rounds: RoundPlan;
    updatedBy: string;
    updatedAt: Date;
  }): Promise<void>;
  /**
   * Locks an application's interviews of one round, any status, until the transaction ends. Every row in the round, so
   * two changes to it always meet on one, whatever is added meanwhile; read the round again after it.
   */
  lockRound(workspaceId: string, applicationId: string, round: number): Promise<void>;
  /** Records a guest interviewer who has not accepted yet on a round (AIV-P1-486). */
  addPending(row: PendingInterviewer & { workspaceId: string }): Promise<void>;
  /** The pending guests of these applications' rounds, or of one invitation. */
  pendingOf(
    workspaceId: string,
    by: { invitationId: string } | { applicationIds: string[] },
  ): Promise<(PendingInterviewer & { workspaceId: string })[]>;
  deletePending(workspaceId: string, id: string): Promise<void>;
  /** Every interview of one application, any status. */
  forApplication(workspaceId: string, applicationId: string): Promise<Interview[]>;
  /**
   * The highest round any interview of the job is in, or with `jobId` null any interview of a job with no plan of its
   * own (those run on the default); 0 with none.
   */
  highestRound(workspaceId: string, jobId: string | null): Promise<number>;
  /** Deletes every interview of the workspace, and with each its scorecard draft. */
  deleteAll(workspaceId: string): Promise<void>;
};

/** A guest interviewer put on a round before accepting their invitation (AIV-P1-486). */
export type PendingInterviewer = {
  id: string;
  interviewId: string;
  applicationId: string;
  round: number;
  invitationId: string;
  addedBy: string;
  addedAt: Date;
};

export type Ports = {
  storeFor(tx: Tx): InterviewStore;
  /** Writes `InterviewScheduled.v1` to the outbox in `tx`, so it commits only with the interview (AIV-P0-014). */
  publishInterviewScheduled(tx: Tx, interview: Interview): Promise<void>;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** The job and its client, or null when the context cannot see it (the jobs contract's `getJob`, under RLS). */
  jobResource(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
  /** Of these jobs, those the context may see, each authorised for the action (the jobs contract's `jobsFor`). */
  jobsFor(
    ctx: WorkspaceContext,
    action: Action,
    jobIds: readonly string[],
  ): Promise<ReadonlyMap<string, JobResource & { stage: string }>>;
  /** The application's person and job, or null (intake's unauthorised read: called before authorising its job). */
  findApplication(
    tx: Tx,
    workspaceId: string,
    applicationId: string,
  ): Promise<{ personId: string; jobId: string; stage: string } | null>;
  /** The job's approved rubric version and its competency ids, or null (the jobs module's unauthorised read). */
  approvedRubric(
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ): Promise<{ id: string; competencies: { id: string }[] } | null>;
  /** Whether `userId` is an active member who can see the job: admin or recruiter, or granted the job or its client. */
  canInterview(ctx: WorkspaceContext, userId: string, job: JobResource): Promise<boolean>;
  /**
   * Whether `invitationId` is a guest interviewer's invitation to this job that is still open (the workspaces
   * contract's `listJobInterviewers`); undefined in an app that does not wire it: guests then cannot be put on a round.
   */
  pendingGuest?(ctx: WorkspaceContext, invitationId: string, job: JobResource): Promise<boolean>;
  /** The ids of the job's guest invitations still open, in one read (AIV-P1-E19). Undefined: nothing is cleared. */
  openGuestIds?(ctx: WorkspaceContext, job: JobResource): Promise<string[]>;
  /** Whether the job still takes changes (not closed), without throwing, for a caller that skips instead of failing. */
  jobIsOpen(ctx: WorkspaceContext, jobId: string): Promise<boolean>;
  isSyntheticWorkspace(ctx: WorkspaceContext): Promise<boolean>;
  /** Throws `JobClosedError` when the job is closed (the jobs contract's `assertJobOpen`, AIV-P1-478). */
  jobOpen(ctx: WorkspaceContext, jobId: string): Promise<void>;
  /** The jobs contract's `holdOpen`: holds the job's row against a close and refuses a closed job (AIV-P1-766). */
  holdOpen(ctx: WorkspaceContext, jobId: string): Promise<void>;
  /**
   * The competencies a candidate's evidence leaves open on the job (the assessment's `interviewGaps`), for a round
   * whose plan names none. Undefined in an app that does not wire it: such a round then cannot be planned there.
   */
  interviewGaps?(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<string[]>;
  /**
   * Appends the meeting link's audit entry (the audit contract's `record`) in the caller's transaction, as its last
   * statement: the tool's name, never the link (AIV-P1-197). Undefined in an app that does not wire it: such an app
   * cannot set a link.
   */
  auditMeetingLink?(
    ctx: WorkspaceContext,
    entry: { interviewId: string; set: boolean; tool: MeetingTool | null },
  ): Promise<void>;
  /**
   * Appends a panel change's audit entry in the caller's transaction (AIV-P1-281): the interview of the interviewer
   * added to or withdrawn from a round, their user id (opaque) and the reason. Undefined in an app that does not wire it:
   * such an app cannot change a panel.
   */
  auditPanel?(
    ctx: WorkspaceContext,
    entry: InterviewOnJob &
      ({ interviewerUserId: string } | { invitationId: string }) & { added: boolean; note: string | null },
  ): Promise<void>;
  /**
   * Appends a moved interview's audit entry (AIV-P1-310) in the caller's transaction: its old and new time. Undefined in
   * an app that does not wire it: such an app cannot move an interview.
   */
  auditRescheduled?(ctx: WorkspaceContext, entry: InterviewOnJob & { from: Date; to: Date }): Promise<void>;
  /**
   * Appends a booked interview's audit entry (AIV-P1-476) in the caller's transaction, as its last statement: its time,
   * interviewer and round. Undefined in an app that does not wire it.
   */
  auditScheduled?(
    ctx: WorkspaceContext,
    entry: InterviewOnJob & { interviewerUserId: string; scheduledAt: Date; roundName: string | null },
  ): Promise<void>;
  /**
   * Takes back the scorecard reminder its interviewer asked for, if it has not left yet (AIV-P1-312), in the caller's
   * transaction: the scorecard is in, or no longer theirs. Undefined in an app that sends no email.
   */
  cancelReminder?(ctx: WorkspaceContext, interviewId: string): Promise<void>;
  /**
   * Takes back the booking email with its calendar file for `interview` at the time it holds, if it still waits for its
   * interviewer's quiet time to end (AIV-P2-182): it moved, or they no longer take part. In the caller's transaction.
   */
  cancelInvitation?(ctx: WorkspaceContext, interview: Interview): Promise<void>;
  newId(): string;
  now(): Date;
};

/** The ids an interview's audit entry carries, so the job's audit trail finds it (AIV-P1-476). */
type InterviewOnJob = { interviewId: string; jobId: string; candidateId: string };
const onJob = (interview: Interview): InterviewOnJob => ({
  interviewId: interview.id,
  jobId: interview.jobId,
  candidateId: interview.candidateId,
});

const panelReasonSchema = z.string().trim().min(1).max(PANEL_REASON_MAX);

/** Validated in the use case, whatever the caller (a server action, intake's choose-for-interview) checked (AGENTS.md 3.7). */
export const createInterviewInputSchema = z.strictObject({
  applicationId: z.uuid(),
  /** The round's number on the job's plan (AIV-P2-095). */
  round: z.int().min(1).max(MAX_ROUNDS),
  interviewerUserId: z.uuid(),
  /** Omitted or null: the interview has no time yet (`to_schedule`). */
  scheduledAt: z.date().nullable().optional(),
  /** Omitted: the round's competencies on the plan, or the candidate's evidence gaps when the plan names none. */
  competencyIds: z.array(z.uuid()).max(50).optional(),
});
export type CreateInterviewInput = z.input<typeof createInterviewInputSchema>;

/** What one transaction is about to book: these applications in one round, with these interviewers. */
export type BookingHold = { applicationIds: readonly string[]; round: number; interviewerUserIds: readonly string[] };

/** The clashes the person was shown and chose to keep the time with (AIV-P2-007); any other warns again (AIV-P1-313). */
const keepClashesSchema = z
  .array(z.strictObject({ interviewerUserId: z.uuid(), clashAt: z.date() }))
  .max(KEPT_CLASHES_MAX)
  .default([]);

export const scheduleInterviewInputSchema = z.strictObject({
  interviewId: z.uuid(),
  scheduledAt: z.date(),
  interviewerUserId: z.uuid(),
  /**
   * The round's other interviewers (AIV-P1-281): each gets an interview of their own at the same time, so each submits
   * their own scorecard.
   */
  panel: z.array(z.uuid()).max(PANEL_MAX).default([]),
  /** Guest interviewers invited to the job who have not accepted yet (AIV-P1-486): they join the round when they accept. */
  pendingGuests: z.array(z.uuid()).max(PANEL_MAX).default([]),
  keepClashes: keepClashesSchema,
  /** The call's link, saved with the time (AIV-P1-197); omitted or null leaves the interview without one. */
  meetingUrl: meetingUrlSchema.nullable().optional(),
});

/** A booked interview's new time (AIV-P1-310). */
export const rescheduleInterviewInputSchema = z.strictObject({
  interviewId: z.uuid(),
  /** The time the person saw: anything else stored by now means someone moved it first, and nothing is written. */
  from: z.date(),
  scheduledAt: z.date(),
  keepClashes: keepClashesSchema,
});
export type RescheduleInterviewInput = z.input<typeof rescheduleInterviewInputSchema>;

/** A time and interviewer to check before scheduling, writing nothing (AIV-P1-236). */
const scheduleSlotSchema = scheduleInterviewInputSchema.pick({
  scheduledAt: true,
  interviewerUserId: true,
  panel: true,
});
export type ScheduleSlot = z.input<typeof scheduleSlotSchema>;

/** A meeting link to store, or null to remove it (AIV-P1-197). */
const meetingLinkSchema = meetingUrlSchema.nullable();
export type ScheduleInterviewInput = z.input<typeof scheduleInterviewInputSchema>;

/** Scheduled or moved, or not yet: the interviewers' other interviews within the hour, and nothing was written. */
export type ScheduleResult = { status: 'scheduled' } | { status: 'clash'; clashes: Clash[] };

export type InterviewFilter = 'ongoing' | 'completed' | 'cancelled';

/** A job's plan or the workspace default, and where it comes from: its own row, the workspace default or built in. */
type PlanSource = { rounds: RoundPlan; source: 'job' | 'workspace' | 'built_in' };

/**
 * A job's plan or the workspace default, where it comes from, and how many of its first rounds already have
 * interviews (AIV-P2-096): those rounds' places are what held interviews are numbered by, so the editor keeps them.
 */
export type RoundPlanView = PlanSource & { roundsInUse: number };

/** An interview with its scorecard draft, for a member who may see the interview. */
export type Scorecard = {
  interview: InterviewView;
  /** Whether this member may change the draft now: its interviewer or an admin, while the interview is open. */
  canEdit: boolean;
  /** Null when nothing is saved yet, and always for a member who is neither its interviewer nor an admin. */
  draft: ScorecardDraft | null;
};

// Interviewers see and run only their own interviews ("see the candidates you interview"); hiring owners see their jobs'.
const ownOnly = (ctx: WorkspaceContext) => ctx.role === 'interviewer';

// SAFETY: a draft is its interviewer's unsubmitted word about a candidate: only they, or a workspace admin, hold it.
export const holdsScorecard = (ctx: WorkspaceContext, interview: Interview) =>
  isAdmin(ctx.role) || interview.interviewerUserId === ctx.userId;

/**
 * The stored interview for the person who holds its scorecard (`holdsScorecard`), on a job they can reach, authorised
 * `scorecard.submit`; throws for anyone else, reading nothing more. Saving a draft and previewing its ratings
 * (AIV-P2-005) share it. With `recruiters`, a recruiter on the job too: recruiters look after an interview's meeting
 * summary for its interviewer (owner decision, 30 Nov 2026, AIV-P2-106), never its scorecard.
 * `shownTo`: whose scorecard the caller's page showed. Row-level security hides an interview whose job the member lost,
 * so nothing stored says it was theirs; their own page does, and gets `JobOutOfReachError` (AIV-P1-710). It is the same
 * for an id that names nothing, so claiming one tells nobody that it exists.
 */
export async function scorecardHolder(
  ports: Pick<Ports, 'storeFor' | 'jobResource' | 'authorize'>,
  ctx: WorkspaceContext,
  interviewId: string,
  recruiters = false,
  shownTo?: string,
): Promise<Interview> {
  const interview = await ports.storeFor(ctx.tx).find(ctx.workspaceId, interviewId);
  if (!interview) {
    const scoped = JOB_SCOPED_ROLES.includes(ctx.role) || ctx.reach !== undefined;
    if (scoped && shownTo === ctx.userId) throw new JobOutOfReachError();
    throw missingJobRecord(ctx, new InterviewError('interview_not_found'));
  }
  if (!holdsScorecard(ctx, interview) && !(recruiters && ctx.role === 'recruiter')) throw new ForbiddenError();
  // SAFETY: the job comes from the stored interview. One the member cannot reach (a hiring owner or interviewer
  // with no grant on it, ADR-005 point 6) is refused, even for the interview's own interviewer.
  const job = await ports.jobResource(ctx, interview.jobId);
  if (!job) throw new ForbiddenError();
  await ports.authorize(ctx, 'scorecard.submit', job);
  return interview;
}

/**
 * What `read` finds, once more under the round's lock, for a write to a scorecard. A hand-over (AIV-P2-213) holds the
 * round, so a save, a fill or a submit on its way at that moment waits for it.
 * SAFETY: `interviewerUserId` is whose scorecard the page showed. A page opened before the hand-over, an admin's too, still
 * holds the words of the person who left however long it stays open: refused (`interviewer_changed`), so they are never
 * stored or submitted as someone else's (AGENTS.md 1.6).
 * SAFETY: a closed job takes no save, fill or submit (`JobClosedError`, AIV-P1-766). The job is held until commit, so a
 * close waits for this write or this write sees it closed; after the round, the order a member's removal takes them in.
 */
export async function heldForWriting<T extends { interview: Interview }>(
  ports: Pick<Ports, 'storeFor' | 'holdOpen'>,
  ctx: WorkspaceContext,
  interviewerUserId: string,
  read: () => Promise<T>,
): Promise<T> {
  const { interview: seen } = await read();
  await ports.storeFor(ctx.tx).lockRound(ctx.workspaceId, seen.applicationId, seen.round);
  const found = await read();
  if (found.interview.interviewerUserId !== interviewerUserId) throw new InterviewError('interviewer_changed');
  await ports.holdOpen(ctx, found.interview.jobId);
  return found;
}

const open = (interview: Interview) => interview.status !== 'completed' && interview.status !== 'cancelled';

/** Throws unless the scorecard still takes a draft: `scorecard_submitted` when completed, `scorecard_closed` when cancelled. */
export function draftOpen(interview: Interview) {
  if (interview.status === 'completed') throw new InterviewError('scorecard_submitted');
  if (!open(interview)) throw new InterviewError('scorecard_closed');
}

/** The stored interview when the context may see it: its job visible and, for an interviewer, their own. */
export async function visibleInterview(
  ports: Pick<Ports, 'storeFor' | 'jobResource'>,
  ctx: WorkspaceContext,
  interviewId: string,
) {
  const interview = await ports.storeFor(ctx.tx).find(ctx.workspaceId, interviewId);
  if (!interview || (ownOnly(ctx) && interview.interviewerUserId !== ctx.userId)) return null;
  // The job comes from the stored interview, never the request; one the context cannot see hides the interview.
  const job = await ports.jobResource(ctx, interview.jobId);
  return job && { interview, job };
}

export function interviewUseCases(ports: Ports) {
  const { storeFor, authorize, jobResource, now } = ports;
  const { openSlotClash, interviewerClash } = slotRules(ports);
  // SAFETY: the link only for whoever may change it (admins and recruiters) or holds the interview; anyone else learns
  // only which tool is saved (AIV-P1-197).
  const shown =
    (ctx: WorkspaceContext) =>
    (interview: Interview): InterviewView => ({
      ...interview,
      status: effectiveStatus(interview, now()),
      scorecardEarly: submittedEarly(interview, now()),
      meetingUrl:
        !JOB_SCOPED_ROLES.includes(ctx.role) || interview.interviewerUserId === ctx.userId
          ? interview.meetingUrl
          : null,
      meetingTool: interview.meetingUrl === null ? null : meetingToolOf(interview.meetingUrl),
    });

  /** Stores the link (or its removal) on an interview whose stored status is `from`, and audits it last. */
  async function storeMeetingLink(
    ctx: WorkspaceContext,
    interview: Interview,
    from: InterviewStatus,
    url: string | null,
  ) {
    if (!ports.auditMeetingLink) throw new Error('The meeting link audit is not wired in this app');
    if (!(await storeFor(ctx.tx).setMeetingUrl(ctx.workspaceId, interview.id, from, url)))
      throw new InterviewError('status_move');
    await ports.auditMeetingLink(ctx, {
      interviewId: interview.id,
      set: url !== null,
      tool: url === null ? null : meetingToolOf(url),
    });
  }

  const visible = (ctx: WorkspaceContext, interviewId: string) => visibleInterview(ports, ctx, interviewId);

  /**
   * The plan a job uses: its own, else the workspace default, else the built-in one; with `jobId` null, the default.
   * Read in the caller's transaction; the caller has authorised it.
   */
  async function planFor(ctx: WorkspaceContext, jobId: string | null): Promise<PlanSource> {
    const store = storeFor(ctx.tx);
    const own = jobId && (await store.findPlan(ctx.workspaceId, jobId));
    if (own) return { rounds: own, source: 'job' };
    const workspace = await store.findPlan(ctx.workspaceId, null);
    return workspace ? { rounds: workspace, source: 'workspace' } : { rounds: BUILT_IN_PLAN, source: 'built_in' };
  }

  /** The stored interview and its job, as the context sees them; one it cannot see is `interview_not_found`. */
  async function scheduledOn(ctx: WorkspaceContext, interviewId: string) {
    const interview = await storeFor(ctx.tx).find(ctx.workspaceId, interviewId);
    // The job comes from the stored interview; one the context cannot see hides the interview.
    const job = interview && (await jobResource(ctx, interview.jobId));
    if (!interview || !job) throw new InterviewError('interview_not_found');
    return { interview, job };
  }

  /**
   * What scheduling checks before it writes, reading only (AIV-P2-007; shared with `checkSchedule`, AIV-P1-236):
   * authorised first, so a granted interviewer or hiring owner is refused (403), not told it does not exist; then
   * `openSlotClash`.
   */
  async function slotClash(
    ctx: WorkspaceContext,
    job: JobResource,
    interview: Interview | null,
    { panel, ...slot }: { scheduledAt: Date; interviewerUserId: string; panel: string[] },
  ) {
    await authorize(ctx, 'interview.schedule', job);
    await ports.jobOpen(ctx, job.jobId);
    const clashes = await openSlotClash(ctx, job, interview, slot);
    for (const interviewerUserId of new Set(panel)) {
      if (interviewerUserId === slot.interviewerUserId) continue;
      if (!(await ports.canInterview(ctx, interviewerUserId, job))) throw new InterviewError('interviewer_not_on_job');
      clashes.push(...(await interviewerClash(ctx, { ...slot, interviewerUserId }, [])));
    }
    return clashes;
  }

  /** The round's interviews of `interview`'s application that are not cancelled, itself included. */
  const roundOf = async (ctx: WorkspaceContext, interview: Pick<Interview, 'applicationId' | 'round'>) =>
    (await storeFor(ctx.tx).forApplication(ctx.workspaceId, interview.applicationId)).filter(
      (other) => other.round === interview.round && other.status !== 'cancelled',
    );

  /**
   * Puts `interviewerUserId` on the round of the scheduled `interview` (AIV-P1-281): an interview of their own at the
   * same time, with its own scorecard. The caller has authorised `interview.schedule` on `job`, and holds the round
   * (`lockRound`) or has just given `interview` its time, uncommitted: nobody can move it before this commits.
   * shortcut: an interviewer added to a booked round is not checked for a clash; add it when that is common.
   */
  async function addToRound(
    ctx: WorkspaceContext,
    job: JobResource,
    interview: Interview,
    interviewerUserId: string,
    // SAFETY: only a guest accepting their own invitation to this job skips the check: their grant was made in the same
    // transaction, and the accepting member cannot read the workspace's members to check it.
    granted = false,
  ) {
    if (!ports.auditPanel) throw new Error('The panel audit is not wired in this app');
    if (!granted) {
      // SAFETY: held before the check, so someone being removed is not put on a round (AIV-P2-213). The round is held already.
      await storeFor(ctx.tx).lockInterviewers(ctx.workspaceId, [interviewerUserId]);
      if (!(await ports.canInterview(ctx, interviewerUserId, job))) throw new InterviewError('interviewer_not_on_job');
    }
    if ((await roundOf(ctx, interview)).some((other) => other.interviewerUserId === interviewerUserId))
      throw new InterviewError('already_on_panel');
    const added: Interview = {
      ...interview,
      id: ports.newId(),
      interviewerUserId,
      status: 'scheduled',
      timesMoved: 0,
      createdBy: ctx.userId,
      createdAt: now(),
    };
    await storeFor(ctx.tx).insert(added);
    // shortcut: each panel interview starts its own guide and counts once in insights; share them per round when
    // panels are common.
    await ports.publishInterviewScheduled(ctx.tx, added);
    return added;
  }

  /**
   * Puts a guest who has not accepted yet on the round of the scheduled `interview` (AIV-P1-486): a row that becomes
   * their own interview when they accept. The caller has authorised `interview.schedule` on `job` and holds the round,
   * and writes the audit entry (`auditPendingAdded`) after its other writes.
   */
  async function addPendingTo(ctx: WorkspaceContext, job: JobResource, interview: Interview, invitationId: string) {
    if (!ports.auditPanel) throw new Error('The panel audit is not wired in this app');
    // SAFETY: only an open guest invitation to this very job; any other id is refused.
    if (!ports.pendingGuest || !(await ports.pendingGuest(ctx, invitationId, job)))
      throw new InterviewError('interviewer_not_on_job');
    const store = storeFor(ctx.tx);
    const waiting = await store.pendingOf(ctx.workspaceId, { applicationIds: [interview.applicationId] });
    if (waiting.some((p) => p.round === interview.round && p.invitationId === invitationId))
      throw new InterviewError('already_on_panel');
    await store.addPending({
      id: ports.newId(),
      workspaceId: ctx.workspaceId,
      interviewId: interview.id,
      applicationId: interview.applicationId,
      round: interview.round,
      invitationId,
      addedBy: ctx.userId,
      addedAt: now(),
    });
  }
  const auditPendingAdded = (ctx: WorkspaceContext, interview: Interview, invitationId: string, note: string | null) =>
    ports.auditPanel?.(ctx, { ...onJob(interview), invitationId, added: true, note });

  const useCases = {
    /**
     * A job's interview rounds (AIV-P2-095) for anyone who may see its interviews; with `jobId` null the workspace
     * default, for admins (`workspace.settings`). Null for a job the context cannot see.
     */
    async getRoundPlan(ctx: WorkspaceContext, jobId: string | null): Promise<RoundPlanView | null> {
      if (jobId === null) {
        await authorize(ctx, 'workspace.settings');
      } else {
        const job = await jobResource(ctx, jobId);
        if (!job) return null;
        await authorize(ctx, 'interview.view', job);
      }
      return {
        ...(await planFor(ctx, jobId)),
        roundsInUse: await storeFor(ctx.tx).highestRound(ctx.workspaceId, jobId),
      };
    },

    /**
     * Replaces a job's rounds (admins and recruiters on the job, `interview.schedule`), or with `jobId` null the
     * workspace default (admins). A job's chosen competencies must be in its approved rubric; the default names none, as
     * it belongs to no rubric. A round that already has interviews stays: a job's plan never shrinks below its own
     * interviews, nor the default below those of the jobs that use it. Interviews
     * already planned keep the name and format they were planned with. Contacts nobody and changes no score or stage.
     */
    async saveRoundPlan(ctx: WorkspaceContext, jobId: string | null, raw: RoundPlan): Promise<void> {
      const rounds = roundPlanSchema.parse(raw);
      const chosen = rounds.flatMap((r) => r.competencyIds ?? []);
      const store = storeFor(ctx.tx);
      if (jobId === null) {
        await authorize(ctx, 'workspace.settings');
        if (chosen.length) throw new InterviewError('competency_not_in_rubric');
      } else {
        const job = await jobResource(ctx, jobId);
        if (!job) throw new InterviewError('job_not_found');
        await authorize(ctx, 'interview.schedule', job);
        if (chosen.length) {
          const rubric = await ports.approvedRubric(ctx.tx, ctx.workspaceId, jobId);
          const inRubric = new Set(rubric?.competencies.map((c) => c.id));
          if (!chosen.every((id) => inRubric.has(id))) throw new InterviewError('competency_not_in_rubric');
        }
      }
      // shortcut: a round is its place in the plan, so only the count of rounds in use is checked here; the editor offers
      // no Remove or Move on those rounds (`roundsInUse`). Give rounds an identity if a client other than the editor saves.
      // SAFETY: with no job, the interviews of every job with no plan of its own, which run on the default.
      // shortcut: the highest round is read before the plan is written (read committed), so an interview planned in a
      // round removed at the same moment can outlive it; take an advisory lock on the job in both paths if it is seen.
      if (rounds.length < (await store.highestRound(ctx.workspaceId, jobId))) throw new InterviewError('round_in_use');
      await store.savePlan({
        id: ports.newId(),
        workspaceId: ctx.workspaceId,
        jobId,
        rounds,
        updatedBy: ctx.userId,
        updatedAt: now(),
      });
    },

    /**
     * The next round of a held interview (AIV-P2-096): the same application in the round after it on the job's plan,
     * with the member as interviewer until it is scheduled and the round's competencies (`createInterview`). Admins
     * and recruiters on the job. Refused once the application has an interview in that round or a later one, so a
     * double click plans one. Contacts nobody and changes no stage: the hiring owner's decision does (AGENTS.md 1.5).
     */
    async planNextRound(ctx: WorkspaceContext, interviewId: string): Promise<{ interviewId: string }> {
      const interview = await storeFor(ctx.tx).find(ctx.workspaceId, interviewId);
      const job = interview && (await jobResource(ctx, interview.jobId));
      if (!interview || !job) throw new InterviewError('interview_not_found');
      await authorize(ctx, 'interview.schedule', job);
      await ports.jobOpen(ctx, job.jobId);
      // Not held yet: a scorecard submitted before the interview's time does not open the next round (AIV-P1-487).
      if (interview.status !== 'completed' || submittedEarly(interview, now()))
        throw new InterviewError('interview_not_held');
      // shortcut: an application the hiring owner has decided on (not advanced, hired, or past this round) can still be
      // planned a round; nobody is contacted, so it only adds work. Read intake's stage here when a decision closes one.
      const next = interview.round + 1;
      // shortcut: two concurrent requests can both pass this read and plan the round twice; lock the application's
      // interviews (or add a unique index once panel rounds of several interviewers are modelled) if that is seen.
      const later = (await storeFor(ctx.tx).forApplication(ctx.workspaceId, interview.applicationId)).some(
        (other) => other.status !== 'cancelled' && other.round >= next,
      );
      if (later) throw new InterviewError('next_round_planned');
      return useCases.createInterview(ctx, {
        applicationId: interview.applicationId,
        round: next,
        interviewerUserId: ctx.userId,
      });
    },

    /**
     * Each submitted scorecard's recommendation on the job, by interview id (AIV-P1-471): what the decision pack shows
     * beside Credalent's suggestion. Only the recommendation, never the notes or ratings, and only to admins and
     * recruiters on the job (`pack.prepare`); a job the context cannot see reads as none.
     */
    async submittedRecommendations(ctx: WorkspaceContext, jobId: string): Promise<Record<string, Recommendation>> {
      const job = await jobResource(ctx, jobId);
      if (!job) return {};
      // SAFETY: hiring owners and interviewers are refused; a draft's notes stay with its interviewer (AGENTS.md 1.3).
      await authorize(ctx, 'pack.prepare', job);
      const rows = await storeFor(ctx.tx).submittedRecommendations(ctx.workspaceId, jobId);
      // A scorecard in before its interview's time is not counted until that time has passed (AIV-P1-487).
      return Object.fromEntries(
        rows
          .filter((r) => !submittedEarly({ status: 'completed', scheduledAt: r.scheduledAt }, now()))
          .map((r) => [r.interviewId, r.recommendation]),
      );
    },

    async submittedRatings(ctx: WorkspaceContext, jobId: string): Promise<Record<string, ScorecardRatings>> {
      const job = await jobResource(ctx, jobId);
      if (!job) return {};
      // SAFETY: an interviewer is refused, and only competency ids with their ratings leave here (AGENTS.md 1.3, 1.9).
      await authorize(ctx, 'pack.view', job);
      const store = storeFor(ctx.tx);
      const held = (await store.list(ctx.workspaceId, ['completed'])).filter((i) => i.jobId === jobId);
      const drafts = await store.listDrafts(
        ctx.workspaceId,
        held.map((i) => i.id),
      );
      return Object.fromEntries(
        [...drafts].map(([id, draft]) => [
          id,
          assessedRatings(draft).map(({ competencyId, rating }) => ({ competencyId, rating })),
        ]),
      );
    },

    async getScorecard(ctx: WorkspaceContext, interviewId: string): Promise<Scorecard | null> {
      const found = await visible(ctx, interviewId);
      if (!found) return null;
      await authorize(ctx, 'interview.view', found.job);
      const holds = holdsScorecard(ctx, found.interview);
      return {
        interview: shown(ctx)(found.interview),
        canEdit: holds && open(found.interview),
        draft: holds ? await storeFor(ctx.tx).findDraft(ctx.workspaceId, interviewId) : null,
      };
    },

    async saveScorecardDraft(
      ctx: WorkspaceContext,
      interviewId: string,
      raw: ScorecardDraft,
      interviewerUserId: string,
    ): Promise<void> {
      const draft = scorecardDraftSchema.parse(raw);
      const { interview } = await heldForWriting(ports, ctx, interviewerUserId, async () => ({
        interview: await scorecardHolder(ports, ctx, interviewId, false, interviewerUserId),
      }));
      draftOpen(interview);
      const ids = draft.competencies.map((c) => c.competencyId);
      // Every competency of the interview's rubric version may be rated (AIV-P1-473), the interview's own first.
      const rated = scorecardCompetencyIds(
        interview,
        await ports.approvedRubric(ctx.tx, ctx.workspaceId, interview.jobId),
      );
      if (new Set(ids).size !== ids.length || !ids.every((id) => rated.includes(id)))
        throw new InterviewError('competency_not_in_interview');
      // A draft's questions are stored as the browser sent them; the submit (AIV-P2-006) rebuilds them on the questions
      // the page shows before it reads `assessedRatings`, so a made-up question never leaves a competency unscored.
      await storeFor(ctx.tx).saveDraft({
        ...draft,
        workspaceId: ctx.workspaceId,
        interviewId,
        updatedBy: ctx.userId,
        updatedAt: now(),
      });
    },

    async holdForBooking(
      ctx: WorkspaceContext,
      jobId: string,
      { applicationIds, round, interviewerUserIds }: BookingHold,
    ): Promise<void> {
      const job = await jobResource(ctx, jobId);
      if (!job) throw new InterviewError('job_not_found');
      await authorize(ctx, 'interview.schedule', job);
      const store = storeFor(ctx.tx);
      for (const held of applicationIds.map((applicationId) => ({ applicationId, round })).toSorted(byRound))
        await store.lockRound(ctx.workspaceId, held.applicationId, held.round);
      await store.lockInterviewers(ctx.workspaceId, interviewerUserIds);
    },

    async createInterview(ctx: WorkspaceContext, raw: CreateInterviewInput): Promise<{ interviewId: string }> {
      const input = createInterviewInputSchema.parse(raw);
      const application = await ports.findApplication(ctx.tx, ctx.workspaceId, input.applicationId);
      // The job comes from the stored application: a job the context cannot see reads as no application.
      const job = application && (await jobResource(ctx, application.jobId));
      if (!application || !job) throw new InterviewError('application_not_found');
      await authorize(ctx, 'interview.schedule', job);
      await ports.jobOpen(ctx, job.jobId);
      const rubric = await ports.approvedRubric(ctx.tx, ctx.workspaceId, job.jobId);
      if (!rubric) throw new InterviewError('rubric_not_approved');
      const inRubric = new Set(rubric.competencies.map((c) => c.id));
      const { rounds: plan } = await planFor(ctx, job.jobId);
      const planned = plan[input.round - 1];
      if (!planned) throw new InterviewError('round_not_in_plan');
      const chosen =
        input.competencyIds ??
        (await roundCompetencies(planned, inRubric, () => {
          if (!ports.interviewGaps) throw new Error('Evidence gaps are not wired in this app');
          return ports.interviewGaps(ctx, application.personId, job.jobId);
        }));
      const competencyIds = [...new Set(chosen)];
      if (!competencyIds.every((id) => inRubric.has(id))) throw new InterviewError('competency_not_in_rubric');
      // SAFETY: held before the check, so no interview is planned with someone who is being removed (AIV-P2-213).
      await storeFor(ctx.tx).lockInterviewers(ctx.workspaceId, [input.interviewerUserId]);
      if (!(await ports.canInterview(ctx, input.interviewerUserId, job)))
        throw new InterviewError('interviewer_not_on_job');
      const scheduledAt = input.scheduledAt ?? null;
      const interview: Interview = {
        id: ports.newId(),
        workspaceId: ctx.workspaceId,
        applicationId: input.applicationId,
        jobId: job.jobId,
        candidateId: application.personId,
        round: input.round,
        roundName: planned.name,
        roundFormat: planned.format,
        interviewerUserId: input.interviewerUserId,
        scheduledAt,
        status: scheduledAt ? 'scheduled' : 'to_schedule',
        rubricVersionId: rubric.id,
        competencyIds,
        meetingUrl: null,
        timesMoved: 0,
        createdBy: ctx.userId,
        createdAt: now(),
      };
      await storeFor(ctx.tx).insert(interview);
      if (scheduledAt) {
        await ports.publishInterviewScheduled(ctx.tx, interview);
        await ports.auditScheduled?.(ctx, {
          ...onJob(interview),
          interviewerUserId: interview.interviewerUserId,
          scheduledAt,
          roundName: interview.roundName,
        });
      }
      return { interviewId: interview.id };
    },

    async checkSchedule(
      ctx: WorkspaceContext,
      at: { interviewId: string } | { jobId: string },
      raw: ScheduleSlot,
    ): Promise<{ clashes: Clash[] }> {
      const slot = scheduleSlotSchema.parse(raw);
      if ('jobId' in at) {
        const job = await jobResource(ctx, z.uuid().parse(at.jobId));
        if (!job) throw new InterviewError('job_not_found');
        return { clashes: await slotClash(ctx, job, null, slot) };
      }
      const { interview, job } = await scheduledOn(ctx, at.interviewId);
      return { clashes: await slotClash(ctx, job, interview, slot) };
    },

    async scheduleInterview(
      ctx: WorkspaceContext,
      raw: ScheduleInterviewInput,
      alongside?: (interviewIds: string[]) => Promise<void>,
    ): Promise<ScheduleResult> {
      const input = scheduleInterviewInputSchema.parse(raw);
      const store = storeFor(ctx.tx);
      const { interview: found } = await scheduledOn(ctx, input.interviewId);
      await store.lockRound(ctx.workspaceId, found.applicationId, found.round);
      const panel = [...new Set(input.panel)].filter((userId) => userId !== input.interviewerUserId);
      await store.lockInterviewers(ctx.workspaceId, [input.interviewerUserId, ...panel]);
      // SAFETY: the round first, as the pick does, or the two could wait on each other; read again under the locks, as the
      // candidate may have booked it meanwhile (AIV-P1-312).
      const { interview, job } = await scheduledOn(ctx, input.interviewId);
      const clashes = await slotClash(ctx, job, interview, input);
      if (!allKept(clashes, input.keepClashes)) return { status: 'clash', clashes };
      if (
        !(await store.schedule(
          ctx.workspaceId,
          interview.id,
          interview.status,
          input.scheduledAt,
          input.interviewerUserId,
        ))
      )
        throw new InterviewError('status_move');
      const scheduled: Interview = {
        ...interview,
        scheduledAt: input.scheduledAt,
        interviewerUserId: input.interviewerUserId,
        status: 'scheduled',
      };
      // The event starts the interview guide (AIV-P2-003); the candidate's invitation is a separate, confirmed step.
      await ports.publishInterviewScheduled(ctx.tx, scheduled);
      // The panel's interviews carry the same link; its one audit entry is the scheduled interview's, below.
      const added = [];
      for (const userId of panel)
        added.push(await addToRound(ctx, job, { ...scheduled, meetingUrl: input.meetingUrl ?? null }, userId));
      // Guests who have not accepted yet wait on the round (AIV-P1-486); their audit entries come last, below.
      const guests = [...new Set(input.pendingGuests)];
      for (const invitationId of guests) await addPendingTo(ctx, job, scheduled, invitationId);
      // The caller's writes (each interviewer's email, AIV-P2-091) go before the audit entries, which stay last.
      await alongside?.([interview.id, ...added.map((a) => a.id)]);
      // In the same transaction, its audit entry after every write (AGENTS.md 3.6).
      if (input.meetingUrl) await storeMeetingLink(ctx, interview, 'scheduled', input.meetingUrl);
      await ports.auditScheduled?.(ctx, {
        ...onJob(scheduled),
        interviewerUserId: scheduled.interviewerUserId,
        scheduledAt: input.scheduledAt,
        roundName: scheduled.roundName,
      });
      for (const invitationId of guests) await auditPendingAdded(ctx, scheduled, invitationId, null);
      // Scheduled together with the round, so no reason of their own: the note stays empty.
      for (const a of added)
        await ports.auditPanel?.(ctx, {
          ...onJob(a),
          interviewerUserId: a.interviewerUserId,
          added: true,
          note: null,
        });
      return { status: 'scheduled' };
    },

    async rescheduleInterview(
      ctx: WorkspaceContext,
      raw: RescheduleInterviewInput,
      alongside?: (interviewIds: string[]) => Promise<void>,
    ): Promise<ScheduleResult> {
      if (!ports.auditRescheduled) throw new Error('The reschedule audit is not wired in this app');
      const { interviewId, from, scheduledAt, keepClashes } = rescheduleInterviewInputSchema.parse(raw);
      const { interview, job } = await scheduledOn(ctx, interviewId);
      await authorize(ctx, 'interview.schedule', job);
      await ports.jobOpen(ctx, job.jobId);
      // SAFETY: a started, due, completed or cancelled interview is a record: its time never changes.
      if (effectiveStatus(interview, now()) !== 'scheduled') throw new InterviewError('not_schedulable');
      if (interview.scheduledAt?.getTime() !== from.getTime()) throw new InterviewError('status_move');
      if (scheduledAt <= now()) throw new InterviewError('time_in_past');
      if (scheduledAt.getTime() === from.getTime()) throw new InterviewError('same_time');
      // The round's interviewers at that time move together.
      const atFrom = async () =>
        (await roundOf(ctx, interview)).filter((other) => other.scheduledAt?.getTime() === from.getTime());
      if ((await atFrom()).some((other) => other.status !== 'scheduled')) throw new InterviewError('not_schedulable');
      const store = storeFor(ctx.tx);
      await store.lockRound(ctx.workspaceId, interview.applicationId, interview.round);
      // SAFETY: read again under the lock: an interviewer added meanwhile moves too, and one moved or withdrawn stays.
      const moving = await atFrom();
      if (!moving.some((other) => other.id === interview.id)) throw new InterviewError('status_move');
      const ids = moving.map((other) => other.id);
      await store.lockInterviewers(
        ctx.workspaceId,
        moving.map((other) => other.interviewerUserId),
      );
      const clashes: Clash[] = [];
      for (const { interviewerUserId } of moving) {
        // SAFETY: someone who lost the job is never booked again, nor emailed its calendar file.
        if (!(await ports.canInterview(ctx, interviewerUserId, job)))
          throw new InterviewError('interviewer_not_on_job', interviewerUserId);
        clashes.push(...(await interviewerClash(ctx, { scheduledAt, interviewerUserId }, ids)));
      }
      if (!allKept(clashes, keepClashes)) return { status: 'clash', clashes };
      // SAFETY: the store moves only a `scheduled` row, so one started while this waited for the lock refuses the round.
      for (const id of ids)
        if (!(await store.move(ctx.workspaceId, id, from, scheduledAt))) throw new InterviewError('status_move');
      // SAFETY: the old time's page link, and with it its meeting link, closes; the new invitation brings a new one.
      await store.closeLinks(ctx.workspaceId, ids, now());
      for (const other of moving) await ports.cancelInvitation?.(ctx, other);
      // No InterviewScheduled.v1: the guide is written once per interview, and no consumer reads the time.
      await alongside?.(ids);
      // After every write (AGENTS.md 3.6).
      for (const other of moving) await ports.auditRescheduled(ctx, { ...onJob(other), from, to: scheduledAt });
      return { status: 'scheduled' };
    },

    /**
     * Adds an interviewer to a scheduled round (AIV-P1-281), such as a guest interviewer who has accepted their
     * invitation: admins and recruiters on the job. Their own interview at the round's time; `alongside` queues their
     * email before the audit entry, which records who added them and why.
     */
    async addInterviewer(
      ctx: WorkspaceContext,
      interviewId: string,
      raw: { interviewerUserId: string; reason: string } | { invitationId: string; reason: string },
      alongside?: (interviewId: string) => Promise<void>,
    ): Promise<{ interviewId: string }> {
      const reason = panelReasonSchema.parse(raw.reason);
      const { interview: found, job } = await scheduledOn(ctx, interviewId);
      await authorize(ctx, 'interview.schedule', job);
      await ports.jobOpen(ctx, job.jobId);
      const store = storeFor(ctx.tx);
      await store.lockRound(ctx.workspaceId, found.applicationId, found.round);
      // SAFETY: read again under the lock: the round may have moved meanwhile, and the new interviewer gets its new time.
      const interview = await store.find(ctx.workspaceId, interviewId);
      if (!interview) throw new InterviewError('interview_not_found');
      if (interview.status !== 'scheduled' || !interview.scheduledAt) throw new InterviewError('not_schedulable');
      if (interview.scheduledAt <= now()) throw new InterviewError('time_in_past');
      // A guest who has not accepted yet waits as a pending row; their audit entry is written there.
      if ('invitationId' in raw) {
        const invitationId = z.uuid().parse(raw.invitationId);
        await addPendingTo(ctx, job, interview, invitationId);
        await auditPendingAdded(ctx, interview, invitationId, reason);
        return { interviewId: interview.id };
      }
      const interviewerUserId = z.uuid().parse(raw.interviewerUserId);
      const added = await addToRound(ctx, job, interview, interviewerUserId);
      await alongside?.(added.id);
      await ports.auditPanel?.(ctx, { ...onJob(added), interviewerUserId, added: true, note: reason });
      return { interviewId: added.id };
    },

    /**
     * The guests waiting on these interviews' rounds (AIV-P1-486), by interview: the invitation ids, for admins and
     * recruiters on each interview's job (`interview.schedule`); a job the context cannot schedule on is left out.
     */
    async listPendingInterviewers(ctx: WorkspaceContext, interviewIds: string[]): Promise<Record<string, string[]>> {
      const store = storeFor(ctx.tx);
      const found: Interview[] = [];
      const seen = new Map<string, JobResource | null>();
      for (const id of new Set(interviewIds)) {
        const interview = await store.find(ctx.workspaceId, id);
        if (!interview) continue;
        if (!seen.has(interview.jobId)) {
          const job = await jobResource(ctx, interview.jobId);
          let allowed: JobResource | null = null;
          if (job)
            try {
              await authorize(ctx, 'interview.schedule', job);
              allowed = job;
            } catch (error) {
              if (!(error instanceof ForbiddenError)) throw error;
            }
          seen.set(interview.jobId, allowed);
        }
        if (seen.get(interview.jobId)) found.push(interview);
      }
      const all = await store.pendingOf(ctx.workspaceId, {
        applicationIds: [...new Set(found.map((i) => i.applicationId))],
      });
      // A revoked or expired invitation is no longer a guest to wait for (AIV-P1-E19): its row goes. No audit entry: no
      // person decided it (AGENTS.md 3.6); the invitation's own revoke or expiry is the record. The open guests are read
      // once per job.
      // shortcut: an invitation that expired and is reissued later has already lost its rows if the list was opened in
      // between, so the recruiter adds the guest to the round again; track revoked and expired apart if that bites.
      const openByJob = new Map<string, Set<string>>();
      const pending: typeof all = [];
      for (const row of all) {
        const jobId = found.find((i) => i.applicationId === row.applicationId)?.jobId;
        const job = jobId ? seen.get(jobId) : null;
        if (job && ports.openGuestIds && !openByJob.has(job.jobId))
          openByJob.set(job.jobId, new Set(await ports.openGuestIds(ctx, job)));
        if (job && ports.openGuestIds && !openByJob.get(job.jobId)?.has(row.invitationId))
          await store.deletePending(ctx.workspaceId, row.id);
        else pending.push(row);
      }
      return Object.fromEntries(
        found.map((i) => [
          i.id,
          pending.filter((p) => p.applicationId === i.applicationId && p.round === i.round).map((p) => p.invitationId),
        ]),
      );
    },

    /**
     * A guest has just accepted their invitation (AIV-P1-486): each round they were put on, still scheduled and still to
     * come, gets an interview of their own with the round's time, and their waiting rows go. Called by the accept in its
     * transaction, as the new member: it writes nothing else and audits who was added to which round.
     */
    async activatePendingInterviewers(
      ctx: WorkspaceContext,
      invitationId: string,
      alongside?: (interviewId: string, addedBy: string) => Promise<void>,
    ): Promise<void> {
      // shortcut: trusts its caller, the accept flow's callback (the invitation just accepted by ctx's user); it is no
      // server action. Check the invitation was accepted by ctx.userId here when the workspaces contract records who
      // accepted it. Until then only an interviewer, scoped to the job below, can ever join a round through it.
      if (ctx.role !== 'interviewer') return;
      const store = storeFor(ctx.tx);
      const joined: Interview[] = [];
      const addedBy = new Map<string, string>();
      const waiting = await store.pendingOf(ctx.workspaceId, { invitationId: z.uuid().parse(invitationId) });
      // In the one order rounds are held in (README, "One lock order"), as a removal at the same moment holds them.
      for (const row of waiting.toSorted(byRound)) {
        await store.lockRound(ctx.workspaceId, row.applicationId, row.round);
        const anchor = (await roundOf(ctx, row)).find(
          (other) => other.status === 'scheduled' && other.scheduledAt && other.scheduledAt > now(),
        );
        const job = anchor && (await jobResource(ctx, anchor.jobId));
        // A round that moved on, was cancelled, lost the job to the guest or is on a closed job leaves nothing to join.
        if (
          anchor &&
          job &&
          (await ports.jobIsOpen(ctx, job.jobId)) &&
          !(await roundOf(ctx, anchor)).some((other) => other.interviewerUserId === ctx.userId)
        ) {
          const added = await addToRound(ctx, job, anchor, ctx.userId, true);
          joined.push(added);
          addedBy.set(added.id, row.addedBy);
        }
        await store.deletePending(ctx.workspaceId, row.id);
      }
      // The guest gets the round's details, as any interviewer does, before the audit entries (AGENTS.md 3.6).
      for (const added of joined) await alongside?.(added.id, addedBy.get(added.id) ?? ctx.userId);
      for (const added of joined)
        await ports.auditPanel?.(ctx, { ...onJob(added), interviewerUserId: ctx.userId, added: true, note: null });
    },

    /**
     * Takes a guest who has not accepted yet off the round of this interview (AIV-P1-E19): admins and recruiters on the
     * job, with a reason, audited last as a withdrawn interviewer named by invitation id. `pending_not_found` when they
     * are not waiting on the round (already accepted, removed or cleared).
     */
    async removePendingInterviewer(
      ctx: WorkspaceContext,
      interviewId: string,
      rawInvitationId: string,
      rawReason: string,
    ): Promise<void> {
      const reason = panelReasonSchema.parse(rawReason);
      const invitationId = z.uuid().parse(rawInvitationId);
      const { interview, job } = await scheduledOn(ctx, interviewId);
      // SAFETY: admins and recruiters on the job only; an interviewer or hiring owner is refused.
      await authorize(ctx, 'interview.schedule', job);
      if (!ports.auditPanel) throw new Error('The panel audit is not wired in this app');
      const store = storeFor(ctx.tx);
      await store.lockRound(ctx.workspaceId, interview.applicationId, interview.round);
      const row = (await store.pendingOf(ctx.workspaceId, { applicationIds: [interview.applicationId] })).find(
        (p) => p.round === interview.round && p.invitationId === invitationId,
      );
      if (!row) throw new InterviewError('pending_not_found');
      await store.deletePending(ctx.workspaceId, row.id);
      await ports.auditPanel(ctx, { ...onJob(interview), invitationId, added: false, note: reason });
    },

    /**
     * Marks an interviewer "not taking part" (AIV-P1-281): their interview is cancelled, so the round completes on the
     * others' scorecards. Admins and recruiters on the job, with a reason, audited last. Refused for the round's last
     * interviewer (`panel_last`) and once submitted (`status_move`).
     */
    async withdrawInterviewer(ctx: WorkspaceContext, interviewId: string, rawReason: string): Promise<void> {
      const reason = panelReasonSchema.parse(rawReason);
      const { interview, job } = await scheduledOn(ctx, interviewId);
      await authorize(ctx, 'interview.schedule', job);
      if (!ports.auditPanel) throw new Error('The panel audit is not wired in this app');
      // The round's rows first, as `issue` takes them: one order, no deadlock (AIV-P1-316).
      await storeFor(ctx.tx).lockRound(ctx.workspaceId, interview.applicationId, interview.round);
      const others = (await roundOf(ctx, interview)).filter((other) => other.id !== interview.id);
      if (!others.length) throw new InterviewError('panel_last');
      if (
        !canMove(interview.status, 'cancelled') ||
        // shortcut: the withdrawn interviewer is not told and keeps the calendar file; send a cancellation when
        // interviewer emails can be withdrawn.
        !(await storeFor(ctx.tx).moveStatus(ctx.workspaceId, interview.id, interview.status, 'cancelled'))
      )
        throw new InterviewError('status_move');
      // The round still happens, so the candidate keeps their page: it moves to a panellist still on it, and with it the
      // meeting link and time that panellist's interview has. Closed only when none of them is still to come.
      // shortcut: a panellist added later has no meeting link of their own, so the page then says the interviewer will
      // send the details; copy the round's link to them when that proves common.
      const remaining = others.find((other) => other.status !== 'completed');
      if (remaining) await storeFor(ctx.tx).moveLinks(ctx.workspaceId, interview.id, remaining.id);
      else await storeFor(ctx.tx).closeLinks(ctx.workspaceId, [interview.id], now());
      await ports.cancelReminder?.(ctx, interviewId);
      await ports.cancelInvitation?.(ctx, interview);
      await ports.auditPanel(ctx, {
        ...onJob(interview),
        interviewerUserId: interview.interviewerUserId,
        added: false,
        note: reason,
      });
    },

    async setMeetingLink(ctx: WorkspaceContext, interviewId: string, raw: string | null): Promise<void> {
      const url = meetingLinkSchema.parse(raw);
      const interview = await storeFor(ctx.tx).find(ctx.workspaceId, interviewId);
      // As scheduling: authorised before anything else, so a granted interviewer or hiring owner gets 403, not "not found".
      const job = interview && (await jobResource(ctx, interview.jobId));
      if (!interview || !job) throw new InterviewError('interview_not_found');
      // SAFETY: admins and recruiters on the job only; an interviewer or hiring owner is refused (AIV-P1-197).
      await authorize(ctx, 'interview.schedule', job);
      if (interview.status === 'completed' || interview.status === 'cancelled')
        throw new InterviewError('interview_ended');
      if (interview.meetingUrl === url) return;
      await storeMeetingLink(ctx, interview, interview.status, url);
    },

    async startInterview(ctx: WorkspaceContext, interviewId: string): Promise<void> {
      const found = await visible(ctx, interviewId);
      if (!found) throw new InterviewError('interview_not_found');
      const { interview, job } = found;
      await authorize(ctx, 'interview.conduct', job);
      // A hiring owner or interviewer runs only the interviews they are the interviewer on.
      if (JOB_SCOPED_ROLES.includes(ctx.role) && interview.interviewerUserId !== ctx.userId) throw new ForbiddenError();
      // A scorecard in before the time still reads scheduled (AIV-P1-487), but a submitted interview never starts.
      if (interview.status === 'completed' || !canMove(effectiveStatus(interview, now()), 'in_progress'))
        throw new InterviewError('status_move');
      if (!(await storeFor(ctx.tx).moveStatus(ctx.workspaceId, interviewId, interview.status, 'in_progress')))
        throw new InterviewError('status_move');
    },

    async getInterview(ctx: WorkspaceContext, interviewId: string): Promise<InterviewView | null> {
      const found = await visible(ctx, interviewId);
      if (!found) return null;
      await authorize(ctx, 'interview.view', found.job);
      return shown(ctx)(found.interview);
    },

    // shortcut: no paging; a pilot workspace holds tens of interviews, page here past ~500.
    async listInterviews(ctx: WorkspaceContext, filter: InterviewFilter): Promise<InterviewView[]> {
      // Workspace-wide roles are checked here; job-scoped ones per job below (with no job they fail closed).
      if (!JOB_SCOPED_ROLES.includes(ctx.role)) await authorize(ctx, 'interview.view', JOBS_IN_REACH);
      // Ongoing also reads the completed ones scored before their time (AIV-P1-487); Completed leaves them out. The
      // split is in SQL, so a long history of completed interviews is not read to find them.
      const rows = await storeFor(ctx.tx).list(
        ctx.workspaceId,
        filter === 'ongoing' ? [...ONGOING, 'completed'] : [filter],
        ownOnly(ctx) ? ctx.userId : undefined,
        { now: now(), early: filter === 'ongoing' },
      );
      // Each job checked once against the context: one it cannot see (not granted) drops its interviews.
      const jobs = await ports.jobsFor(ctx, 'interview.view', [...new Set(rows.map((r) => r.jobId))]);
      return rows.filter((r) => jobs.has(r.jobId)).map(shown(ctx));
    },

    /** The demo seed's reset (AIV-P2-001): admins; refuses unless the workspace is flagged synthetic. */
    async purgeSyntheticInterviews(ctx: WorkspaceContext): Promise<void> {
      await authorize(ctx, 'workspace.settings');
      if (!(await ports.isSyntheticWorkspace(ctx))) throw new InterviewError('not_synthetic');
      await storeFor(ctx.tx).deleteAll(ctx.workspaceId);
    },
  };
  return useCases;
}
