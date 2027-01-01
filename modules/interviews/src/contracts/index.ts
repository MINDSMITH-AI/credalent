// The only public surface of @credalent/interviews (ADR-002).
import type { Tx } from '@credalent/db';
import type { EventDefinition } from '@credalent/db/outbox';
import type { InWorkspace, WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import type {
  BookingHold,
  CreateInterviewInput,
  InterviewFilter,
  RescheduleInterviewInput,
  RoundPlanView,
  ScheduleInterviewInput,
  ScheduleResult,
  ScheduleSlot,
  Scorecard,
} from '../application/interviews.ts';
import type {
  CheckTimesInput,
  CheckTimesResult,
  OfferedTimes,
  OfferTimesInput,
  OfferTimesResult,
  Picked,
  PickOutcome,
  PickPage,
  TimeOfferView,
} from '../application/offers.ts';
import type { OpenInterview } from '../application/handOver.ts';
import type { IssuedLink, JoinPage } from '../application/candidateLinks.ts';
import type {
  AssistResult,
  LibraryTaskView,
  LiveTaskView,
  OwnCodeFile,
  RevealedTask,
  SentTask,
  SaveToLibraryInput,
  TaskPage,
  TaskVariant,
  VariantInput,
} from '../application/liveTasks.ts';
import type { RevealInput } from '../domain/liveTask.ts';
import type { Consent } from '../domain/consent.ts';
import type { StoredGuide } from '../application/guide.ts';
import type { SubmitScorecardInput, SubmittedScorecard } from '../application/submit.ts';
import type { GuideStatus } from '../domain/guide.ts';
import type { MeetingSummaryView, ScorePreview } from '../application/summary.ts';
import type { AllowOutcome, ConnectOutcome, MeetingAttempt } from '../application/teams.ts';
import type { TeamsTranscriptView } from '../application/teamsTranscripts.ts';
import type { TranscriptView } from '../application/transcripts.ts';
import type { Clash, InterviewView } from '../domain/interview.ts';
import type { RoundPlan } from '../domain/roundPlan.ts';
import type { Recommendation, ScorecardDraft, ScorecardRatings } from '../domain/scorecard.ts';

export {
  effectiveStatus,
  InterviewError,
  JobOutOfReachError,
  KEPT_CLASHES_MAX,
  submittedEarly,
  PANEL_MAX,
  PANEL_REASON_MAX,
  scorecardDueDays,
} from '../domain/interview.ts';
export { STATUSES as INTERVIEW_STATUSES } from '../domain/interview.ts';
export type { Clash, Interview, InterviewErrorCode, InterviewStatus, InterviewView } from '../domain/interview.ts';
export type {
  CheckTimesInput,
  CheckTimesResult,
  OfferedTime,
  OfferedTimes,
  OfferTimesInput,
  OfferTimesResult,
  Picked,
  PickOutcome,
  PickPage,
  TimeOfferView,
} from '../application/offers.ts';
export { OFFER_TIMES_MAX, pickPath, type OfferChannel } from '../domain/offer.ts';
export type { IssuedLink, JoinPage } from '../application/candidateLinks.ts';
export { GUIDELINES_VERSION, joinPath } from '../domain/candidateLink.ts';
export type {
  AssistResult,
  LibraryTaskView,
  LiveTaskView,
  OwnCodeFile,
  RevealedTask,
  SentTask,
  SaveToLibraryInput,
  TaskPage,
  TaskVariant,
  VariantInput,
} from '../application/liveTasks.ts';
export {
  ANSWER_FORMATS,
  ANSWER_MAX,
  answerInputSchema,
  ASSIST_CAPS,
  originSchema,
  DISCLOSURE_MAX,
  MINUTES_MAX,
  MINUTES_MIN,
  SCENARIO_MAX,
  revealInputSchema,
  taskPath,
  TITLE_MAX,
  type AiPolicy,
  type AnswerFormat,
  type RevealInput,
} from '../domain/liveTask.ts';
export { CONSENT_VERSION, type Consent, type ConsentAnswers } from '../domain/consent.ts';
export type { StoredGuide } from '../application/guide.ts';
export { AI_POLICIES, GUIDE_STATUSES, type GuideGap, type GuideStatus } from '../domain/guide.ts';
export { MEETING_URL_MAX, meetingToolOf, meetingUrlSchema, type MeetingTool } from '../domain/meetingLink.ts';
export {
  MAX_ROUNDS,
  ROUND_FORMATS,
  ROUND_NAME_MAX,
  roundPlanSchema,
  type PlanRound,
  type RoundFormat,
  type RoundPlan,
} from '../domain/roundPlan.ts';
export type { MeetingSummaryView, ScorePreview } from '../application/summary.ts';
export type { AllowOutcome, ConnectOutcome, MeetingAttempt } from '../application/teams.ts';
export type { TeamsTranscriptView } from '../application/teamsTranscripts.ts';
export { plainText, stripTags, toMs, VOICE_TAG, vttToCues, type Cue } from '../domain/cues.ts';
export { CONNECT_MINUTES } from '../domain/teams.ts';
export type { TranscriptView } from '../application/transcripts.ts';
export {
  clock,
  LINE_TEXT_MAX,
  PROPOSAL_NOTES,
  SPEAKER_ROLES,
  TRANSCRIPT_MAX_LINES,
  TRANSCRIPT_RETENTION_DAYS,
  transcriptLinesSchema,
  type ProposalNote,
  type SpeakerRole,
  type TranscriptLine,
} from '../domain/transcript.ts';
export {
  FINDINGS,
  includedByDefault,
  lowersEvidence,
  SUMMARY_MAX_CHARS,
  summaryTextSchema,
} from '../domain/summary.ts';
export type { Finding, Proposal, ProposalStatus, ProposedStrength, SummaryStatus } from '../domain/summary.ts';
export type {
  CreateInterviewInput,
  InterviewFilter,
  RescheduleInterviewInput,
  RoundPlanView,
  ScheduleInterviewInput,
  ScheduleResult,
  ScheduleSlot,
  Scorecard,
} from '../application/interviews.ts';
export type { SubmitScorecardInput, SubmittedScorecard } from '../application/submit.ts';
export {
  assessedRatings,
  MARKS,
  NOTE_MAX,
  notAssessed,
  RATINGS,
  rebuildDraft,
  RECOMMENDATIONS,
  scorecardCompetencyIds,
  scorecardDraftSchema,
  scorecardRatingsSchema,
  toInterviewNoteEvidence,
  nothingAssessed,
  unexplained,
} from '../domain/scorecard.ts';
export type {
  DraftCompetency,
  InterviewNoteEvidence,
  LiveTaskNote,
  Mark,
  Rating,
  Recommendation,
  ScorecardDraft,
  ScorecardRatings,
} from '../domain/scorecard.ts';

const interviewEvent = z.strictObject({ interviewId: z.uuid(), applicationId: z.uuid() });

/**
 * Written to `interviews.outbox` in the transaction that gives an interview a time. Strict and opaque ids only, so a
 * name or a time in the payload is refused (AGENTS.md 1.2, 3.1).
 */
export const InterviewScheduledV1 = {
  type: 'InterviewScheduled.v1',
  payload: interviewEvent,
} satisfies EventDefinition<z.infer<typeof interviewEvent>>;

/** Written by the scorecard submit that completes an interview (AIV-P2-006), the same shape as `InterviewScheduled.v1`. */
export const InterviewCompletedV1 = {
  type: 'InterviewCompleted.v1',
  payload: interviewEvent,
} satisfies EventDefinition<z.infer<typeof interviewEvent>>;

const summaryEvent = z.strictObject({ summaryId: z.uuid(), interviewId: z.uuid() });

/**
 * Written to `interviews.outbox` in the transaction that stores a pasted meeting summary (AIV-P1-115); the worker's
 * job `interviews.summary.analyse` then proposes a rating per competency from it, to fill the scorecard draft. Strict and opaque ids only: the summary's
 * text stays in `interviews.meeting_summaries` (AGENTS.md 1.2, 3.1).
 */
export const MeetingSummarySubmittedV1 = {
  type: 'MeetingSummarySubmitted.v1',
  payload: summaryEvent,
} satisfies EventDefinition<z.infer<typeof summaryEvent>>;

const fetchRequest = z.strictObject({ interviewId: z.uuid() });

/**
 * A Teams transcript to fetch (AIV-P2-100), consumed by this module's worker job.
 * Ids only: the join link and everything Graph answers stay out of events (AGENTS.md 1.2, 3.1).
 */
export const TeamsTranscriptRequestedV1 = {
  type: 'TeamsTranscriptRequested.v1',
  payload: fetchRequest,
} satisfies EventDefinition<z.infer<typeof fetchRequest>>;

/**
 * The candidate's side of a time offer (AIV-P1-312), built by `createTimePicks`. No session: the link's token is the only
 * credential, and it reaches its own interview only. Null for every link that is not open (unknown, expired, replaced,
 * used, its interview booked, started or cancelled, its job closed, its candidate withdrawn or not advanced, its workspace
 * suspended), so the answer is the same for all.
 */
export interface TimePicks {
  /** The job, the round and the times, each `gone` or not. Writes nothing, however often it is opened. */
  openPick(token: string): Promise<PickPage | null>;
  /**
   * Books the offered time under the checks of `scheduleInterview`, in one transaction, and writes
   * `InterviewScheduled.v1`; `alongside` queues the emails; `interview.time_picked` is audited last, by the candidate.
   * `taken`, writing nothing, when the time is gone. Repeated for the time this link booked: `booked` again, writing
   * nothing. Of two picks of one interviewer's time, or two presses, one books.
   */
  pickTime(
    token: string,
    at: Date,
    alongside?: (scope: { tx: Tx; workspaceId: string }, picked: Picked) => Promise<void>,
  ): Promise<PickOutcome | null>;
}

/**
 * The candidate's interview page (AIV-P1-199), built by `createInterviewJoin`. No session: the link's token is the only
 * credential, and it reaches its own interview only. Null for every link that is not open (unknown, expired, revoked, its
 * interview cancelled or its scorecard submitted, its workspace suspended), so the answer is the same for all.
 */
export interface InterviewJoin {
  /**
   * The job, the round, the time, the call's tool and, once the guidelines are ticked, the call's link. Before the
   * tick the response holds no link. Writes nothing, however often it is opened.
   */
  openJoin(token: string): Promise<JoinPage | null>;
  /**
   * "I have read the guidelines": stores the time and `GUIDELINES_VERSION` once on the link and audits
   * `interview.guidelines_read` last, by the candidate; returns the page with the call's link. A repeat writes nothing.
   * Null for a closed link or another wording version. Changes no score, rank or stage.
   */
  confirmGuidelines(token: string, version: string): Promise<JoinPage | null>;
  /**
   * The candidate's answers (AIV-P1-200): a transcript, live tasks and extra time (`ConsentAnswers`). Stores a new row with
   * the time and the wording version (`CONSENT_VERSION`) and audits `interview.consent_recorded` last, by the candidate;
   * the newest row is in force. Until the scheduled time any answer is taken, then only "stop transcription". A repeat of
   * the answer in force writes nothing; `taken` is false for an answer not allowed after the start. Null for a closed link, another wording version or input that is not three
   * booleans. Joining never depends on it, and nothing that scores, ranks or moves a candidate reads it.
   */
  recordConsent(token: string, version: string, answers: unknown): Promise<{ page: JoinPage; taken: boolean } | null>;
}

/**
 * The candidate's live task page (AIV-P2-055), built by `createTaskLinks`. No session: the link's token is the only
 * credential, and it reaches its own task only. Null for every link that is not open (unknown, past its close, closed by
 * the interviewer, answered, time up, its interview no longer in progress, its workspace suspended), so the answer is the
 * same for all. Nothing that scores, ranks or moves a candidate reads what it stores.
 */
export interface TaskLinks {
  /** The job and the task, the time left and the saved answer. Writes nothing, however often it is opened. */
  openTask(token: string): Promise<TaskPage | null>;
  /** The page's script has the task in front of the candidate: the time box starts, once. */
  startTask(token: string): Promise<TaskPage | null>;
  /**
   * Saves the answer text, its format and, on an AI-allowed task, the disclosure (`answerInputSchema`); nothing else is
   * taken. With `submit` the task is answered and the link closes (`sent`). Null for a closed link or a malformed input.
   */
  saveAnswer(token: string, answer: unknown, submit: boolean): Promise<TaskPage | 'sent' | null>;
  /** "Ask for more time": shown on the interviewer's panel until given. No effect on any rating or score. */
  askForTime(token: string): Promise<TaskPage | null>;
  /**
   * One prompt to the AI helper on an AI-allowed task whose time box runs (AIV-P2-056): stored with its reply, tokens and
   * time, and shown to the interviewer. `allowance_used` at the attempt's cap or the workspace's spent daily budget, with
   * no model call; `unavailable` when no reply came back, nothing stored; `refused` for a task that does not allow AI or
   * is not opened, or a prompt off `assistPromptSchema`, and `gone` for a link that is not open, before any model call.
   */
  askLiveTaskAssistant(token: string, prompt: unknown): Promise<AssistResult>;
}

/**
 * The candidate's interview page asking for the task sent to it (AIV-P2-102), built by `createPageTasks`: the same task
 * actions as `TaskLinks`, with the interview page's link (`/i/<token>`) as the credential, which reaches the live tasks
 * of its own round only. Null for every link that is not open.
 */
export interface PageTasks extends TaskLinks {
  /** The page asks (every 5 seconds): stamps it open and returns the task sent to it, if any. Changes no score. */
  pollTask(token: string): Promise<{ page: TaskPage | null } | null>;
}

/** Every call takes the request context from `WorkspacesContract.withWorkspace` and runs in its scoped transaction. */
export interface InterviewsContract {
  /**
   * An interview of one application on the job it belongs to, for a round, with an interviewer and the competencies to
   * investigate. The round is a number on the job's plan, and its name and format are copied from it; with no
   * `competencyIds`, the round's own, or the candidate's evidence gaps. With `scheduledAt` it is `scheduled` and
   * writes `InterviewScheduled.v1`; without, it is `to_schedule` ("Not scheduled yet"). Admins and recruiters on the job (`interview.schedule`). Throws, writing nothing:
   * `InterviewError` `application_not_found` (unknown, or its job hidden from the context), `rubric_not_approved`,
   * `competency_not_in_rubric` (a competency not in the approved version), `interviewer_not_on_job` (not an active
   * member who can see the job), `round_not_in_plan` (past the plan's last round); `ForbiddenError` for any other role;
   * a zod error for a malformed input; a plain `Error` when the round needs the candidate's gaps and the app wired no
   * `interviewGaps`.
   */
  createInterview(ctx: WorkspaceContext, input: CreateInterviewInput): Promise<{ interviewId: string }>;
  /**
   * Admins and recruiters on the job: holds every round and interviewer one transaction is about to book, in the one
   * order the module takes them, until it commits (AIV-P2-213). First, by a caller that books in more than one step.
   */
  holdForBooking(ctx: WorkspaceContext, jobId: string, booking: BookingHold): Promise<void>;
  /**
   * A job's interview rounds (AIV-P2-095): its own plan, else the workspace default, else three built-in rounds. For
   * anyone who may see the job's interviews (`interview.view`); null for a job the context cannot see. With `jobId`
   * null, the workspace default, for admins (`workspace.settings`). `roundsInUse`: the highest round the job's interviews
   * are in (for the default, those of jobs with no plan of their own), the rounds the editor keeps in place (AIV-P2-096).
   */
  getRoundPlan(ctx: WorkspaceContext, jobId: string | null): Promise<RoundPlanView | null>;
  /**
   * Replaces a job's rounds (admins and recruiters on the job) or, with `jobId` null, the workspace default (admins).
   * Throws `InterviewError` `job_not_found`, `competency_not_in_rubric` (not in the job's approved rubric, or any
   * competency on the default), `round_in_use` (fewer rounds than the job's interviews are in, or for the default, those
   * of the jobs with no plan of their own); `ForbiddenError`.
   */
  saveRoundPlan(ctx: WorkspaceContext, jobId: string | null, rounds: RoundPlan): Promise<void>;
  /**
   * Plans the round after a completed interview, on the job's plan, for the same application (AIV-P2-096), with the
   * member as interviewer and no time. Admins and recruiters on the job. Throws `InterviewError` `interview_not_found`,
   * `interview_not_held` (not completed), `next_round_planned` (that round or a later one exists), `round_not_in_plan`
   * (it was the plan's last round); `ForbiddenError`.
   */
  planNextRound(ctx: WorkspaceContext, interviewId: string): Promise<{ interviewId: string }>;
  /**
   * Gives a `to_schedule` interview its time and interviewer, and writes `InterviewScheduled.v1` (AIV-P2-007). Contacts
   * nobody. When the interviewer, or one of the `panel`, has another scheduled or running interview within the hour it returns `clash` with
   * them all and writes nothing, unless `keepClashes` has each of them (AIV-P1-313: the ones the person was shown). Admins and recruiters on the job (`interview.schedule`; `ForbiddenError`
   * otherwise). With `meetingUrl` it also stores the link, as `setMeetingLink` does, in the same transaction. Throws
   * `InterviewError` `interview_not_found`, `not_schedulable` (it has a time, or started or ended),
   * `time_in_past` (not after the clock's now), `interviewer_not_on_job`, `interviewer_has_draft` (a new interviewer
   * while the current one holds a scorecard draft), `status_move` (changed meanwhile).
   */
  /**
   * `alongside` runs in the schedule's transaction once it is stored, with the interview and each panel member's own
   * interview (`panel`, AIV-P1-281: same time, each audited as `interview.interviewer_added`), before the audit entries.
   */
  scheduleInterview(
    ctx: WorkspaceContext,
    input: ScheduleInterviewInput,
    alongside?: (interviewIds: string[]) => Promise<void>,
  ): Promise<ScheduleResult>;
  /**
   * Moves a booked interview that has not started to a new time (AIV-P1-310), with every interviewer of its round at that
   * time, or none. Contacts nobody; `alongside` runs in the transaction with the moved interviews' ids (each interviewer's
   * updated calendar file), before one `interview.rescheduled` audit entry per interview with its old and new time. A
   * clash is answered as in `scheduleInterview`, for every interviewer of the round. Admins and recruiters on the job (`ForbiddenError` otherwise). Throws
   * `interview_not_found`, `not_schedulable` (no time yet, started, due, completed or cancelled, or one of the round's
   * is), `status_move` (its time is no longer `from`, or one of the round's started meanwhile), `time_in_past`,
   * `same_time`, `interviewer_not_on_job` (the error's `interviewerUserId` says who).
   */
  rescheduleInterview(
    ctx: WorkspaceContext,
    input: RescheduleInterviewInput,
    alongside?: (interviewIds: string[]) => Promise<void>,
  ): Promise<ScheduleResult>;
  /**
   * Offers the candidate one to three times for an interview with no time yet, to choose one by a signed link
   * (AIV-P1-312). Books nothing. It replaces the interview's earlier offer, whose link then opens nothing. The token is
   * returned, and given to `alongside` (the candidate's email, in the transaction), once: only its SHA-256 is stored.
   * Valid 7 days or until the last time, whichever is first. `interview.times_offered` is audited last. A clash is never
   * offered: `clash`, writing nothing. Admins and recruiters on the job (`ForbiddenError` otherwise). Throws as
   * `scheduleInterview` does, and `not_interviewing` once the job is closed or the candidate withdrew or was not advanced;
   * a zod error for no time, more than three or the same one twice. `offerId` is made with the preview: confirmed again,
   * an emailed offer is `repeated`, writing nothing, and one to copy gets a new link, as the first was never seen.
   */
  offerTimes(
    ctx: WorkspaceContext,
    input: OfferTimesInput,
    alongside?: (offered: OfferedTimes) => Promise<void>,
  ): Promise<OfferTimesResult>;
  /**
   * Issues the candidate's interview page link for the invitation (AIV-P1-199): `/i/<token>` (`joinPath`), the token
   * returned once and only its SHA-256 stored. Admins and recruiters on the job (`ForbiddenError` otherwise), for a
   * booked interview whose time is still to come (`not_schedulable` otherwise). It replaces the earlier link and closes
   * 2 hours after the scheduled time, or when the interview is moved, cancelled or its scorecard submitted. `replaced`:
   * it revoked a link that was still open. Two issued at once leave one open.
   */
  issueCandidateLink(ctx: WorkspaceContext, interviewId: string): Promise<IssuedLink>;
  /**
   * Which of these interviews have an open page link (AIV-P1-307), for "Link created, not emailed" where Credalent sends
   * no email: only for admins and recruiters on each interview's job, nothing for the rest. Writes nothing, returns no token.
   */
  listOpenLinks(ctx: WorkspaceContext, interviewIds: string[]): Promise<string[]>;
  /**
   * Reveals a live task (AIV-P2-055): the guide's task on one of the interview's competencies, or a library task offered
   * for it (`listTaskLibrary`), with the title, AI-use policy and minutes from the preview; the scenario is the stored
   * one. Returns the link's token once (`taskPath`); only its hash is stored. Its interviewer or an admin, on a job they
   * reach (`ForbiddenError` for anyone else, an interviewer with no grant on the job included). Throws `InterviewError`
   * `task_not_started` unless the interview is in progress, `task_open` while another task takes answers,
   * `no_task_consent` when the candidate said no to live tasks (AIV-P1-200), `task_not_found`, `interview_not_found`,
   * `variant_duplicate` for a variant (AIV-P2-056) matching its original or a task already revealed on the job;
   * a zod error for a malformed input. Source `own` is a task the interviewer writes on one of the interview's
   * competencies: `own_task_invalid` when it is too long or a known phrase in it asks for a personal trait. Writes no score, stage or status.
   */
  revealLiveTask(ctx: WorkspaceContext, interviewId: string, input: RevealInput): Promise<RevealedTask>;
  /**
   * "Send to candidate" (AIV-P2-102): as `revealLiveTask`, but bound to the candidate's interview page, with no token to
   * paste. Also throws `task_consent_unanswered` until the candidate said yes to live tasks, `page_not_open` unless that
   * page asked in the last 30 seconds, and `warm_up_only` for a
   * multiple-choice task (`options`) that is the competency's first. Extra time the candidate agreed to is added.
   */
  sendLiveTask(ctx: WorkspaceContext, interviewId: string, input: RevealInput): Promise<SentTask>;
  /** The interview's revealed tasks, newest first, as they stand now; an answer only once sent. Who as `revealLiveTask`. */
  getLiveTasks(ctx: WorkspaceContext, interviewId: string): Promise<LiveTaskView[]>;
  /**
   * "Make a variant for this candidate" (AIV-P2-056): the guide's or library's task rewritten on its surface, stored
   * nowhere until revealed with source `variant`. Who as `revealLiveTask`. `variant_failed` when no variant came back,
   * `variant_duplicate` when two drafts matched a task already revealed on the job, `task_not_found`.
   */
  draftTaskVariant(ctx: WorkspaceContext, interviewId: string, input: VariantInput): Promise<TaskVariant>;
  /**
   * The workspace library's tasks on the interview's competencies (by name), only those saved from jobs the member
   * reaches (a job-scoped member: granted ones). Who as `revealLiveTask`.
   */
  listTaskLibrary(ctx: WorkspaceContext, interviewId: string): Promise<LibraryTaskView[]>;
  /**
   * The lines of the candidate's own files the evidence cites for the interview's competencies (AIV-P2-103), at most 200
   * each, from repositories credited to them, with the question to ask. Send one with source `explain_own_code`; an
   * evidence item that is not in this list is `task_not_found`. Who as `revealLiveTask`.
   */
  listOwnCode(ctx: WorkspaceContext, interviewId: string): Promise<OwnCodeFile[]>;
  /** Saves the guide's task on a competency of the interview to the library, with the preview's title, policy and minutes. */
  saveTaskToLibrary(ctx: WorkspaceContext, interviewId: string, input: SaveToLibraryInput): Promise<{ taskId: string }>;
  /** "Give 10 more minutes": the time box and the link move on together. `task_closed` once it takes no answers. */
  extendLiveTask(ctx: WorkspaceContext, attemptId: string): Promise<void>;
  /** "Close task": the link stops working; an opened task keeps its last saved answer. `task_closed` once it takes none. */
  closeLiveTask(ctx: WorkspaceContext, attemptId: string): Promise<void>;
  /**
   * The candidate's answer in force for an interview (AIV-P1-200): null when there is none (counts as no), undefined when
   * the member is neither a holder of `interview.schedule` on its job (admins, recruiters) nor its own interviewer, so a
   * hiring owner never sees it and the page shows no consent lines. Read only by the transcript and challenge gates, the
   * live page and the interview calendar's panel.
   */
  getConsent(ctx: WorkspaceContext, interviewId: string): Promise<Consent | null | undefined>;
  /** `getConsent` for several interviews at once, by interview id; a not visible interview is absent, one with no answer is null. */
  listConsents(ctx: WorkspaceContext, interviewIds: string[]): Promise<Record<string, Consent | null>>;
  /** What `offerTimes` would answer, with the same refusals, writing nothing: for its preview. */
  checkTimes(ctx: WorkspaceContext, input: CheckTimesInput): Promise<CheckTimesResult>;
  /**
   * Takes back an offer nobody has chosen from yet (AIV-P1-784): its link opens nothing. `alongside` stops its email if it
   * has not left. `interview.times_withdrawn` is audited last. Who as `offerTimes`. Throws `not_schedulable` once a time
   * was chosen or booked; with no open offer it does nothing. Contacts nobody.
   */
  withdrawTimes(
    ctx: WorkspaceContext,
    interviewId: string,
    alongside?: (offerId: string) => Promise<void>,
  ): Promise<void>;
  /**
   * The offers still to act on or just answered (AIV-P1-312), for admins and recruiters (none for other roles): waiting,
   * its email not delivered, every time gone, expired, or picked and not yet held. Writes nothing.
   */
  listTimeOffers(ctx: WorkspaceContext): Promise<TimeOfferView[]>;
  /**
   * Admins and recruiters on the job (AIV-P1-281): adds an interviewer who may interview on the job to a scheduled
   * round, as an interview of their own at its time; `alongside` queues their email. Throws `already_on_panel`,
   * `interviewer_not_on_job`, `not_schedulable`. Audited with the reason.
   */
  addInterviewer(
    ctx: WorkspaceContext,
    interviewId: string,
    input: { interviewerUserId: string; reason: string } | { invitationId: string; reason: string },
    alongside?: (interviewId: string) => Promise<void>,
  ): Promise<{ interviewId: string }>;
  /**
   * The guest interviewers who are on these interviews' rounds but have not accepted yet (AIV-P1-486), by interview id,
   * as invitation ids: for admins and recruiters on each job; an interview they cannot schedule is absent. A row whose
   * invitation was revoked or has expired is removed here and not listed (AIV-P1-E19).
   */
  listPendingInterviewers(ctx: WorkspaceContext, interviewIds: string[]): Promise<Record<string, string[]>>;
  /**
   * Called as a guest accepts their invitation, in the accept's transaction (AIV-P1-486): each round they were put on that
   * is still scheduled and to come, on a job still open, gets an interview of their own; the waiting rows are removed.
   * `alongside` queues the guest's email for each new interview (with who put them on the round), before the audit entry,
   * which is written per round last.
   */
  activatePendingInterviewers(
    ctx: WorkspaceContext,
    invitationId: string,
    alongside?: (interviewId: string, addedBy: string) => Promise<void>,
  ): Promise<void>;
  /**
   * Admins and recruiters on the job (AIV-P1-E19): takes a guest who has not accepted yet off the round of this interview.
   * Throws `pending_not_found`. Audited with the reason, by invitation id.
   */
  removePendingInterviewer(
    ctx: WorkspaceContext,
    interviewId: string,
    invitationId: string,
    reason: string,
  ): Promise<void>;
  /**
   * Admins and recruiters on the job (AIV-P1-281): "not taking part": cancels one interviewer's interview of a round
   * with others, so the round completes on theirs. Throws `panel_last`, `status_move`. Audited with the reason.
   */
  withdrawInterviewer(ctx: WorkspaceContext, interviewId: string, reason: string): Promise<void>;
  /**
   * The owner and admins (AIV-P2-213): the interviews a person still has to hold or score, those whose offered times
   * name them included, each with who else is on its round and whether only its scorecard is missing. With `receivers`
   * (a removal), this person's bookings and theirs are held until commit first.
   */
  listOpenInterviewsOf(ctx: WorkspaceContext, userId: string, receivers?: readonly string[]): Promise<OpenInterview[]>;
  /**
   * The owner and admins (AIV-P2-213): `to` takes the interview from `from`, with its offered times. An unsubmitted
   * scorecard is deleted, never passed on (AGENTS.md 1.6). `alongside` queues their email when it has a time. Audited last. Throws `status_move` (it ended, or is
   * no longer `from`'s), `interviewer_not_on_job` (grant the job first) or `already_on_panel`.
   */
  handOverInterview(
    ctx: WorkspaceContext,
    interviewId: string,
    who: { from: string; to: string },
    alongside?: () => Promise<void>,
  ): Promise<void>;
  /**
   * What `scheduleInterview` would say about a time and interviewer, writing nothing (AIV-P1-236): for a stored
   * interview, or for a job's interview not created yet (choosing a candidate with a time, AIV-P1-247). The same rule
   * and the same refusals, plus `job_not_found` for a job the context cannot see; `clashes` are the other
   * interviews within the hour, of the interviewer and the `panel`.
   */
  checkSchedule(
    ctx: WorkspaceContext,
    at: { interviewId: string } | { jobId: string },
    slot: ScheduleSlot,
  ): Promise<{ clashes: Clash[] }>;
  /**
   * Sets, changes or (with null) removes the interview's meeting link (AIV-P1-197, ADR-019): an https Teams, Google
   * Meet or Zoom link, audited as `interview.meeting_link_set` or `interview.meeting_link_removed` with the tool's name,
   * never the link. Admins and recruiters on the job (`interview.schedule`; `ForbiddenError` otherwise). Throws
   * `InterviewError` `interview_not_found`, `interview_ended` (completed or cancelled), `status_move` (ended meanwhile);
   * a zod error for a refused link, whose message never repeats it. The same link again changes and audits nothing.
   */
  setMeetingLink(ctx: WorkspaceContext, interviewId: string, url: string | null): Promise<void>;
  /**
   * Moves an interview to `in_progress` from `to_schedule`, `scheduled` or `scorecard_due` (`status_move` otherwise).
   * Admins and recruiters on the job; hiring owners and interviewers only on the interviews they hold
   * (`ForbiddenError`). An interview the context cannot see is `interview_not_found`.
   */
  startInterview(ctx: WorkspaceContext, interviewId: string): Promise<void>;
  /**
   * Ongoing (`to_schedule`, `scheduled`, `in_progress`, `scorecard_due`), completed or cancelled interviews, soonest first and those
   * with no time last, each with the status to show now. Only jobs the context can see; an interviewer sees their own.
   */
  listInterviews(ctx: WorkspaceContext, filter: InterviewFilter): Promise<InterviewView[]>;
  /** One interview with the status to show now, or null when the context cannot see it (as in `listInterviews`). */
  getInterview(ctx: WorkspaceContext, interviewId: string): Promise<InterviewView | null>;
  /**
   * An interview (as `getInterview`, null when the context cannot see it) with its scorecard draft (AIV-P2-004). The
   * draft is returned only to the interview's interviewer and to admins; `canEdit` is theirs while the interview is not
   * completed or cancelled. Reads nothing of the assessment.
   */
  getScorecard(ctx: WorkspaceContext, interviewId: string): Promise<Scorecard | null>;
  /**
   * Each submitted scorecard's recommendation on the job, by interview id (AIV-P1-471), for the decision pack: only the
   * recommendation, to admins and recruiters on the job (`pack.prepare`, else `ForbiddenError`); `{}` for a job the
   * context cannot see.
   */
  submittedRecommendations(ctx: WorkspaceContext, jobId: string): Promise<Record<string, Recommendation>>;
  /**
   * The ratings of each submitted scorecard on the job, by interview id (AIV-P1-801): the score's history leaves out a
   * Partly shown, which moves no score, and what was rated before a merge. A competency id and its rating only, never a
   * note or a name, to who may read the job's packs (`pack.view`, else `ForbiddenError`); `{}` for a job the context
   * cannot see.
   */
  submittedRatings(ctx: WorkspaceContext, jobId: string): Promise<Record<string, ScorecardRatings>>;
  /**
   * The interview's guide (AIV-P2-003): `ready` with its competencies' descriptions, questions, live tasks and probes,
   * `no_gaps`, or `failed` ("Guide could not be generated"). Null before the worker has stored one, or when the
   * context cannot see the interview (as `getInterview`). Reads only.
   */
  getGuide(ctx: WorkspaceContext, interviewId: string): Promise<StoredGuide | null>;
  /** Each ongoing interview the context sees (as `listInterviews`) that has a guide, with its status. */
  guideStatuses(ctx: WorkspaceContext): Promise<Map<string, GuideStatus>>;
  /**
   * The "Walk through ..." probes of the candidate's newest ready guide on the job, for the profile's "Needs live
   * verification" (`candidate.view` on the job; none for a job the context cannot see).
   */
  guideProbes(
    ctx: WorkspaceContext,
    candidateId: string,
    jobId: string,
  ): Promise<{ competencyId: string; text: string }[]>;
  /**
   * Stores the interview's scorecard draft, replacing the earlier one. It changes no score, stage or status: the
   * assessment changes only when the scorecard is submitted (AIV-P2-006). Only the interview's interviewer, on a job
   * they can reach, or a workspace admin: `ForbiddenError`, storing nothing, for anyone else, an interviewer or hiring
   * owner with no grant on the job included; when `interviewerUserId` is the member and their jobs do not include it (or
   * it does not exist: the same answer), that error is a `JobOutOfReachError` (AIV-P1-710). Throws `InterviewError` `interview_not_found`, `scorecard_submitted` (completed:
   * "Already submitted"), `scorecard_closed` (cancelled), `interviewer_changed` (`interviewerUserId`, whose scorecard the page showed, no
   * longer holds the interview, AIV-P2-213), `competency_not_in_interview` (a competency outside the interview's rubric version, or one listed twice; any competency of that version may be rated, AIV-P1-473); a zod
   * error for a draft that is not `scorecardDraftSchema`. A closed job takes no save, fill or submit: `JobClosedError`,
   * the stored draft kept (AIV-P1-766).
   */
  saveScorecardDraft(
    ctx: WorkspaceContext,
    interviewId: string,
    draft: ScorecardDraft,
    interviewerUserId: string,
  ): Promise<void>;
  /**
   * What the scorecard's ratings would do to the candidate's latest assessment (AIV-P2-005): the assessment's
   * `previewScoreChange` on the interview, strength and proven level before and after per rated competency and the
   * backed score. Writes nothing. Who as `saveScorecardDraft`: its interviewer or a workspace admin, on a job they can
   * reach (`scorecard.submit`); anyone else, a recruiter or hiring owner included, gets `ForbiddenError`. Throws
   * `InterviewError` `interview_not_found`, `not_assessed` (no assessment yet) and `preview_changed` (the assessment
   * refused it: not the latest, evidence not yet scored), and `interview_not_held` (still ahead and not started,
   * AIV-P1-774); a zod error for malformed ratings.
   */
  previewScorecardRatings(ctx: WorkspaceContext, interviewId: string, ratings: ScorecardRatings): Promise<ScorePreview>;
  /**
   * Submits the interview's stored scorecard draft (AIV-P2-006), in the caller's one transaction: the interview is
   * `completed` (from `to_schedule`, `in_progress` or `scorecard_due`) and writes `InterviewCompleted.v1`; the draft,
   * rebuilt on the questions the page shows, is kept as the submitted scorecard, its recommendation included (it changes
   * no stage); each rated competency's note is recorded as `interview_note` evidence ("Interviewer's scorecard, 26 Nov"),
   * except Partly shown, which the preview shows changing nothing;
   * and the ratings are applied through the assessment's `applyScoreChange` with `previewId`, each note as its reason,
   * so the new snapshot and one `score.changed` audit entry per rating are the last statements. A competency not assessed
   * in this round has no rating: no evidence, no change, no entry; it stays a gap. `previewId` is the
   * `previewScorecardRatings` result the person saw, null with nothing rated. Who as `saveScorecardDraft`. Throws, storing
   * nothing: `InterviewError` `interview_not_found`, `scorecard_submitted` ("Already submitted": a second submit, or a
   * double click), `scorecard_closed` (cancelled), `interviewer_changed` (as `saveScorecardDraft`), `interview_not_held` (scheduled ahead), `scorecard_incomplete` (a
   * competency neither rated nor marked as not tested, or rated with no note), `not_assessed`, `competency_not_in_rubric`
   * and `preview_changed` (the assessment is not the one previewed); `ForbiddenError`; a zod error for a malformed input.
   * A closed job is refused as `saveScorecardDraft`; the job is held until commit, so a close waits for the submit.
   */
  submitScorecard(ctx: WorkspaceContext, interviewId: string, input: SubmitScorecardInput): Promise<SubmittedScorecard>;
  /**
   * Stores a pasted meeting summary or call transcript on the interview (plain text, 1 to 60,000 characters) and writes
   * `MeetingSummarySubmitted.v1`, so the worker proposes what it shows per competency. It changes no score, evidence
   * or stage and is not audited: nothing has been decided (AGENTS.md 1.5). Who: its interviewer, a workspace admin, or
   * a recruiter, who looks after summaries for the interviewers (AIV-P2-106), each on a job they can reach;
   * `ForbiddenError`, storing nothing, for anyone else. Throws `InterviewError` `summary_empty`, `summary_too_long`, `interview_not_found`
   * (another workspace's too), `scorecard_submitted`, `scorecard_closed`, `interview_not_held` (still scheduled) and
   * `summary_pending` (an earlier summary is being analysed or waits for a decision).
   */
  submitMeetingSummary(ctx: WorkspaceContext, interviewId: string, text: string): Promise<{ summaryId: string }>;
  /**
   * Queues the analysis of the interview's newest stored transcript (AIV-P2-101): as `submitMeetingSummary`, but the
   * worker reads its lines by role, so a finding resting on an interviewer's question, or on a short reply to one, is
   * dropped ("Answer led by the interviewer · not counted"), a short or unattributed one is "Unclear in the
   * transcript", and each kept excerpt carries its line's time. No text is copied into the summary. Who as
   * `storeTranscript` (never a recruiter). Throws `InterviewError` `transcript_not_found`, `transcript_purged`
   * ("Transcript deleted after 30 days"), and those of `submitMeetingSummary` but the text's.
   */
  submitTranscriptSummary(
    ctx: WorkspaceContext,
    interviewId: string,
    /** The one fetched from Teams, whatever was uploaded since (AIV-P2-100). */
    source?: 'teams',
  ): Promise<{ summaryId: string }>;
  /**
   * The interview's newest meeting summary for who may act on it (as `submitMeetingSummary`), while its scorecard is
   * open (null otherwise): its status, "Unusual content in this summary", one proposal per competency the interview
   * tests (finding, the quoted excerpt, the reason) and the ids of the competencies already rated in the draft. Never
   * the summary's text or a rating. Writes nothing.
   */
  getMeetingSummary(ctx: WorkspaceContext, interviewId: string): Promise<{ summary: MeetingSummaryView | null } | null>;
  /**
   * Fills the interviewer's scorecard draft from the proposals of `competencyIds` (AIV-P2-097): each one's rating and
   * its excerpt, quoted, as the note; the draft's other competencies, marks and recommendation stay. The summary is
   * `filled` (the others' proposals declined), so it fills once. No score, evidence, stage or audit entry: the
   * scorecard submit is what scores. Returns the draft as stored to who holds the scorecard, null to a recruiter (the
   * draft is the interviewer's unsubmitted word). Who as `submitMeetingSummary`; a recruiter may not fill a competency
   * the interviewer has rated (`competency_rated`). Throws `InterviewError` `summary_not_found`, `summary_decided` (not
   * waiting for a decision), `proposal_not_found` (a competency the summary does not cover), `competency_rated`,
   * `scorecard_submitted`, `scorecard_closed`, `interviewer_changed` (as `saveScorecardDraft`), and `JobClosedError` for a
   * closed job; anything thrown stores nothing.
   */
  fillScorecardFromSummary(
    ctx: WorkspaceContext,
    summaryId: string,
    competencyIds: readonly string[],
    interviewerUserId: string,
  ): Promise<ScorecardDraft | null>;
  /**
   * Declines every proposal: no draft, score, evidence or audit entry is written, and the summary stays on the
   * interview. Who as `submitMeetingSummary`. Throws `summary_not_found`, `summary_decided`.
   */
  declineSummaryProposals(ctx: WorkspaceContext, summaryId: string): Promise<void>;
  /**
   * The candidate, job and prompt version of a summary's proposal for a competency, for AI feedback on it (AIV-P1-126);
   * null when the workspace has no such proposal. Unauthorised: ids and a version only, and the caller authorises the
   * job before acting. Writes nothing.
   */
  proposalSubject(
    ctx: WorkspaceContext,
    summaryId: string,
    competencyId: string,
  ): Promise<{ candidateId: string; jobId: string; promptVersion: string | null } | null>;
  /**
   * Keeps the call's transcript by speaker and time (AIV-P2-099): `lines` as `transcriptLinesSchema` (roles, never
   * speaker names; at most 2,000 lines and 60,000 characters). Only with the candidate's consent to transcription in
   * force at the call's start (AIV-P1-200; no answer counts as no), and only the lines that end before a later
   * withdrawal. Its lines are purged `TRANSCRIPT_RETENTION_DAYS` later. Not audited: nothing is decided. Who: its
   * interviewer or a workspace admin, on a job they reach; `ForbiddenError`, storing nothing, for anyone else, a
   * recruiter included. Throws `InterviewError` `no_transcription_consent`, `transcript_empty`, `transcript_too_long`,
   * `transcript_invalid`, `interview_not_found` (another workspace's too), `scorecard_submitted`, `scorecard_closed`.
   */
  storeTranscript(ctx: WorkspaceContext, interviewId: string, lines: unknown): Promise<{ transcriptId: string }>;
  /**
   * The interview's newest transcript with its lines (none once purged), or null with none. Who as `storeTranscript`;
   * throws `ForbiddenError` or `interview_not_found` likewise. Writes nothing.
   */
  getTranscript(ctx: WorkspaceContext, interviewId: string): Promise<TranscriptView | null>;
  /**
   * The demo seed's reset (`pnpm db:seed --reset`): deletes the workspace's interviews. Admins. Throws
   * `InterviewError('not_synthetic')`, deleting nothing, unless the workspace is flagged synthetic. The flag is the only
   * check: interviews carry no synthetic mark of their own, so it deletes every one in a flagged workspace.
   */
  purgeSyntheticInterviews(ctx: WorkspaceContext): Promise<void>;
}

/**
 * A member's own Microsoft Teams (AIV-P1-198, ADR-020), for admins and recruiters (`ForbiddenError` otherwise). Built by
 * `createTeamsConnections`. The commands that ask Microsoft take the app's workspace steps, so no transaction is open
 * meanwhile. No answer, error or log carries a token, a code, the state or a join link, but the join link to its caller.
 */
export type TeamsConnections = {
  /** Whether the app has its Microsoft settings; without them nothing can be connected or created. */
  available: boolean;
  /** The member's connection in this workspace, or null. */
  getTeamsConnection(ctx: WorkspaceContext): Promise<{ organisation: string | null } | null>;
  /**
   * Where "Connect Microsoft Teams" sends the browser, and the PKCE verifier that browser alone keeps until it returns
   * (`CONNECT_MINUTES`); null when not `available`.
   */
  startTeamsConnect(ctx: WorkspaceContext): Promise<{ url: string; verifier: string } | null>;
  /**
   * Microsoft's answer to the browser that started it: `connected` (stored sealed, audited `teams.connected`),
   * `admin_consent` (the organisation's admin must approve the app first), `expired` (not this member, workspace or
   * browser, or too late) or `failed`; nothing is stored but on `connected`.
   */
  finishTeamsConnect(
    inWorkspace: InWorkspace,
    answer: {
      state: string;
      verifier: string;
      code?: string | undefined;
      error?: string | undefined;
      description?: string | undefined;
    },
  ): Promise<ConnectOutcome>;
  /**
   * "Allow Teams transcripts" (AIV-P2-100), admins only (`workspace.settings`): where the Microsoft 365 admin approves
   * Credalent's app for their organisation, and the browser's verifier, as `startTeamsConnect`.
   */
  startTranscriptConsent(ctx: WorkspaceContext): Promise<{ url: string; verifier: string } | null>;
  /** Microsoft's answer: `allowed` (the tenant is stored on the workspace, audited), `refused` or `expired`. */
  finishTranscriptConsent(
    ctx: WorkspaceContext,
    answer: { state: string; verifier: string; tenantId?: string | undefined; error?: string | undefined },
  ): Promise<AllowOutcome>;
  /**
   * "Get the Teams transcript" (AIV-P2-100): asks the worker to fetch it, for who holds the scorecard (`ForbiddenError`
   * otherwise). Throws `interview_not_held` before the call or without a Teams link, `no_transcription_consent`, and as
   * `storeTranscript` for a closed scorecard.
   */
  requestTeamsTranscript(ctx: WorkspaceContext, interviewId: string): Promise<void>;
  /** After "End interview and review": the same, fifteen minutes later, once; nothing where it could not come. */
  followTeamsTranscript(ctx: WorkspaceContext, interviewId: string): Promise<void>;
  /** Where the fetch stands; null for who does not hold the scorecard, and where there is no Teams call to fetch. */
  getTeamsTranscript(ctx: WorkspaceContext, interviewId: string): Promise<TeamsTranscriptView | null>;
  /** Says which numbered speaker is the candidate; throws `transcript_not_found` for a number it does not have. */
  nameTranscriptCandidate(ctx: WorkspaceContext, interviewId: string, speaker: number): Promise<void>;
  /** Deletes the member's connection, audited `teams.disconnected`; the meetings it created stay. */
  disconnectTeams(ctx: WorkspaceContext): Promise<void>;
  /** The same for a member who leaves the workspace or whose new role schedules nothing, by the caller who authorised that. */
  endTeamsConnection(ctx: WorkspaceContext, userId: string, reason: 'membership_ended' | 'role_changed'): Promise<void>;
  /**
   * The Teams meeting of a video round about to be scheduled, in the scheduling member's own calendar with nobody invited:
   * its `joinUrl`, or why there is none (`reconnect`: no connection, or Microsoft ended it, which deletes it). Neither
   * for a clash not kept, or an interview that is no video call: `scheduleInterview` then answers. Throws as it does.
   */
  createTeamsMeeting(
    inWorkspace: InWorkspace,
    slot: Pick<ScheduleInterviewInput, 'interviewId' | 'scheduledAt' | 'interviewerUserId' | 'panel' | 'keepClashes'>,
  ): Promise<MeetingAttempt>;
};
