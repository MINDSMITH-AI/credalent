import type { PeopleFilter } from '../domain/application.ts';
export type { PeopleFilter } from '../domain/application.ts';
// The only public surface of @credalent/intake (ADR-002).
import type { Tx } from '@credalent/db';
import type { EventDefinition } from '@credalent/db/outbox';
import type { WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import type { CvCheck, LinkOrigin, Source } from '../domain/application.ts';
import type {
  AddExistingInput,
  AddExistingResult,
  PreviewAddExistingInput,
  PreviewAddExistingResult,
  ApplicationListItem,
  PersonApplication,
  CheckBatchInput,
  ChooseForInterviewInput,
  ChooseForInterviewResult,
  ChooseOptions,
  MoveFromInboxInput,
  MoveFromInboxResult,
  NewApplication,
  ReceiveApplicationInput,
  ReceiveApplicationResult,
  ReceiveBatchInput,
  ReceiveCareersApplicationInput,
  RemoveFromJobInput,
  RemoveFromJobResult,
  RestoreToJobInput,
  RestoreToJobResult,
} from '../application/applications.ts';
import type { ChannelUseCases } from '../application/channels.ts';
import type { InvitationPreview, InvitationTarget } from '../application/invitations.ts';
import type { SheetImportView } from '../application/sheetImports.ts';
import type { RowChoice, SheetMapping } from '../domain/sheet.ts';
import type { PracticalFactsInput } from '../domain/practicalFacts.ts';
import type { StoredPracticalFacts } from '../application/practicalFacts.ts';

export {
  ADDABLE_REASONS,
  CHANNEL_DAILY_CAP,
  CHANNEL_WORDING_KEY,
  CHANNELS,
  MAX_ADD_WAITING,
  REVIEW_REASONS,
} from '../domain/channel.ts';
export type { ArrivalStatus, Channel, ReviewReason } from '../domain/channel.ts';
export type {
  ChannelArrivalInput,
  ChannelArrivalResult,
  JobChannels,
  ReviewItem,
  SetChannelInput,
} from '../application/channels.ts';
export { CONNECT_MINUTES as OUTLOOK_CONNECT_MINUTES } from '../domain/outlook.ts';
export type { ConnectOutlookOutcome, OutlookStatus } from '../application/outlook.ts';
export {
  CHOICE_REASON_MAX,
  chosenOrDecided,
  IntakeError,
  SheetRowsChanged,
  LINK_ORIGINS,
  MAX_ADD_EXISTING,
  MAX_BATCH_ARRIVALS,
  MAX_INBOX_MOVE,
  normalizeApplySource,
  PERSONAL_DATA_FIELDS,
  REMOVABLE,
  REMOVAL_REASONS,
  saveBatchId,
  SOURCES,
  STAGES,
} from '../domain/application.ts';
export type { ApplySource, CvCheck, LinkOrigin, RemovalReason, Source, Stage } from '../domain/application.ts';
export { MAX_SHEET_ROWS, SHEET_FIELDS } from '../domain/sheet.ts';
export {
  LOCATION_MAX,
  NOTICE_MAX_DAYS,
  practicalFactsSchema,
  RIGHT_TO_WORK,
  SALARY_CURRENCIES,
  salaryAgainstBand,
  salarySchema,
  SHIFTS,
} from '../domain/practicalFacts.ts';
export type {
  FactField,
  FactSource,
  PracticalFacts,
  PracticalFactsInput,
  SalaryView,
  Shift,
} from '../domain/practicalFacts.ts';
export type { StoredPracticalFacts } from '../application/practicalFacts.ts';
export type {
  MatchedPerson,
  OnJob,
  RowChoice,
  RowMatch,
  SheetField,
  SheetMapping,
  SheetStatus,
  SheetUnreadable,
} from '../domain/sheet.ts';
export type { SheetImportView, SheetRowView } from '../application/sheetImports.ts';
export type {
  AddExistingInput,
  AddExistingPorts,
  AddExistingResult,
  NotAdded,
  PreviewAddExistingInput,
  PreviewAddExistingResult,
  ApplicationListItem,
  PersonApplication,
  CheckBatchInput,
  ChooseForInterviewInput,
  ChooseForInterviewResult,
  ChooseOptions,
  InterviewPorts,
  MoveFromInboxInput,
  MoveFromInboxResult,
  NewApplication,
  ReceiveApplicationInput,
  ReceiveApplicationResult,
  ReceiveBatchInput,
  ReceiveCareersApplicationInput,
  RemoveFromJobInput,
  RemoveFromJobResult,
  RestoreToJobInput,
  RestoreToJobResult,
} from '../application/applications.ts';
export type {
  Invitee,
  InvitationPage,
  InvitationPageView,
  InvitationPreview,
  InvitationTarget,
} from '../application/invitations.ts';
export { INVITATION_CONSENT_VERSION, INVITATION_DAYS, INVITE_MESSAGE_MAX } from '../domain/invitation.ts';

/**
 * Written to `intake.outbox` in the transaction that records an arrival or a member's link; evidence ingestion
 * consumes it on the `evidence` queue and reads every GitHub repository link (AIV-P1-076). Strict and
 * opaque ids only, so a link or a name in the payload is refused (AGENTS.md 1.2, 3.1).
 */
export const ApplicationReceivedV1 = {
  type: 'ApplicationReceived.v1',
  payload: z.strictObject({ applicationId: z.uuid(), sourceId: z.uuid() }),
} satisfies EventDefinition<{ applicationId: string; sourceId: string }>;

/**
 * A person picked a held application (AIV-P2-160): evidence reads the links kept for the candidate and maps them on the
 * job, or assessment scores them where mapping is off. Opaque ids only.
 */
export const ApplicationReleasedV1 = {
  type: 'ApplicationReleased.v1',
  payload: z.strictObject({ applicationId: z.uuid(), candidateId: z.uuid(), jobId: z.uuid() }),
} satisfies EventDefinition<{ applicationId: string; candidateId: string; jobId: string }>;

/**
 * Written to `intake.outbox` when a recruiter starts a sheet import and when they confirm its mapping (AIV-P1-103); the
 * worker reads the sheet, or its rows and CV links. Strict and opaque ids only: no sheet value in the payload.
 */
export const SheetImportRequestedV1 = {
  type: 'SheetImportRequested.v1',
  payload: z.strictObject({ sheetImportId: z.uuid() }),
} satisfies EventDefinition<{ sheetImportId: string }>;

/** Read the next page of a job's linked Outlook folder (AIV-P2-174). The job's opaque id only. */
export const OutlookSyncRequestedV1 = {
  type: 'OutlookSyncRequested.v1',
  payload: z.strictObject({ jobId: z.uuid() }),
} satisfies EventDefinition<{ jobId: string }>;

/** Every call takes the request context from `WorkspacesContract.withWorkspace` and runs in its scoped transaction. */
// A recruiter in a group (ADR-029 point 11, AIV-P2-219): every command that adds to a job (sheet imports, channels,
// invitations, upload links, "Add to job", the batch) needs a job they work on. One they cannot see is
// `IntakeError('job_not_found')`, one they only look at `ForbiddenError`; a person they do not reach is never offered,
// invited or added, and an import or link of their own on a job since lost reads as not found or expired.
export interface IntakeContract {
  // CVs that arrive with nobody at the screen (AIV-P2-167, AIV-P2-168, AIV-P2-170). Admins and recruiters only
  // (`candidate.create`: `ForbiddenError` otherwise), on a job of the workspace (`IntakeError('job_not_found')`).
  /** Which channels are on for the job, and whether today's cap of automatic arrivals is reached. */
  jobChannels: ChannelUseCases['jobChannels'];
  /** Turns a channel on (the standing right-to-process confirmation required) or off; audited. */
  setChannel: ChannelUseCases['setChannel'];
  /**
   * Takes one arrived attachment: see `application/channels.ts`. Throws `IntakeError` `channel_off`, `job_closed`,
   * `idempotency_conflict` and, for the API channel, `file_type`, `file_too_large`, `file_empty`, `file_rejected` and
   * `daily_limit`. The caller has authenticated the channel.
   */
  receiveChannelArrival: ChannelUseCases['receiveChannelArrival'];
  /** The worker's half: a stored file's scan settled. */
  settleChannelFile: ChannelUseCases['settleChannelFile'];
  listNeedsReview: ChannelUseCases['listNeedsReview'];
  dismissArrival: ChannelUseCases['dismissArrival'];
  addWaiting: ChannelUseCases['addWaiting'];
  // Inviting someone who applied themselves to another job (AIV-P2-023). Admins and recruiters only
  // (`candidate.create`, no job: `ForbiddenError` for job-scoped roles).
  /**
   * Who and which job a send would be, for its preview. Writes nothing. Throws `IntakeError` `job_not_found`, or
   * `not_invitable` for a person who never applied themselves, or is archived, merged, hired or asked to be deleted;
   * `JobClosedError` for a closed job.
   */
  previewInvitation(ctx: WorkspaceContext, input: InvitationTarget): Promise<InvitationPreview>;
  /**
   * Stores one invitation, replacing an unanswered one, runs `alongside` with its token (the caller queues the email
   * there) and audits it last: `application.invite_sent` with `alongside`, else `application.invite_link_created`. The
   * token is returned once and stored as its hash only. Refusals as `previewInvitation`.
   */
  createInvitation(
    ctx: WorkspaceContext,
    input: InvitationTarget,
    alongside?: (sent: { invitationId: string; expiresAt: Date; token: string }) => Promise<void>,
  ): Promise<{ invitationId: string; token: string; expiresAt: Date }>;
  /**
   * The preview of "Add to job" (AIV-P2-156): who of `personIds` would be added and who would be refused. Writes
   * nothing. Admins and recruiters; `JobClosedError` for a closed job.
   */
  previewAddExisting(ctx: WorkspaceContext, input: PreviewAddExistingInput): Promise<PreviewAddExistingResult>;
  /**
   * "Add to job" confirmed: eligibility is checked again, people who applied themselves are refused and the rest are
   * added under one right-to-process confirmation, audited `intake.batch_confirmed` last. Admins and recruiters. Throws
   * `IntakeError('confirmation_required' | 'batch_already_added' | ...)` and `JobClosedError`, writing nothing.
   */
  addExistingToJob(ctx: WorkspaceContext, input: AddExistingInput): Promise<AddExistingResult>;
  /**
   * Records one arrival: finds or creates the person, creates their application for the job or reuses it (a second
   * arrival adds a source), and writes `ApplicationReceived.v1`. Admins and recruiters. Throws
   * `IntakeError('job_not_found')`, writing nothing, when the job is not in the workspace.
   */
  receiveApplication(ctx: WorkspaceContext, input: ReceiveApplicationInput): Promise<ReceiveApplicationResult>;
  /**
   * One application from the candidate site's apply form (AIV-P3-008): as `receiveApplication` with source "Careers
   * page", but the arrival carries the applicant's own consent (`applicantConsented: true`), which is what lets the
   * worker read it with no import batch. The person is found or created by the signed-in candidate's verified email, never
   * by a CV. `IntakeError('already_applied')`, writing nothing, is thrown only for the
   * same `applyKey` sent twice, or a verified person's earlier careers-page arrival on the job; never from a lookup by
   * email or CV. Throws `IntakeError('consent_required')` for anything but `true`
   * and `IntakeError('job_not_found')`. The caller is the candidate site's context, not a member: it has checked that
   * the job is published and that the workspace is the job's.
   */
  receiveCareersApplication(
    ctx: WorkspaceContext,
    input: ReceiveCareersApplicationInput,
  ): Promise<ReceiveApplicationResult>;
  /**
   * Adds the CVs of one save of "Add applicants" under one confirmation (AIV-P1-104): records the batch (who, when, job,
   * wording version, count), receives each arrival with its `batchId`, and audits `intake.batch_confirmed` last, all in
   * the caller's transaction. Admins and recruiters. Throws `IntakeError('confirmation_required')` unless
   * `rightToProcessConfirmed` is `true`, `IntakeError('batch_too_large')` past `MAX_BATCH_ARRIVALS` CVs and
   * `IntakeError('job_not_found')`, writing nothing. The worker reads only
   * arrivals that carry a batch. `batchId` is the save's idempotency key (AIV-P1-102): a batch with that id already
   * recorded throws `IntakeError('batch_already_added')`, adding nobody.
   */
  receiveBatch(
    ctx: WorkspaceContext,
    input: ReceiveBatchInput,
  ): Promise<{ batchId: string; applications: ReceiveApplicationResult[] }>;
  /**
   * The check before adding (AIV-P1-102), one entry per CV hash in order: the person the same CV file already belongs
   * to (the person `receiveBatch` would file it under), their name on the record unless still unnamed, whether they are
   * on this job, the titles of their other jobs and their latest submission to this job's client. Writes nothing, and
   * nothing is added until the recruiter confirms. Admins and recruiters (`candidate.create`; `ForbiddenError`). Throws
   * `IntakeError('job_not_found')` and a zod error for a malformed input.
   */
  checkBatch(ctx: WorkspaceContext, input: CheckBatchInput): Promise<CvCheck[]>;
  /**
   * Who already has each address on their record, for a CV nobody holds by its file (AIV-P1-782), with what `checkBatch`
   * says of a person; an address nobody the caller sees has is absent. The address alone is not enough to file a CV by:
   * the caller applies the rest of the rule. Writes nothing. Refusals as `checkBatch`.
   */
  checkCvEmails(ctx: WorkspaceContext, input: { jobId: string; emails: string[] }): Promise<Map<string, CvCheck[]>>;
  /**
   * Of `fileIds`, those already on an application (AIV-P1-530: never discarded). `candidate.create`; a recruiter in a
   * group names the job the files were uploaded for, which they must work on (ADR-029 point 11).
   */
  attachedFiles(ctx: WorkspaceContext, fileIds: string[], jobId?: string): Promise<Set<string>>;
  /**
   * A member adds a work link on an application: stored as a `recruiter` source with who added it and announced with
   * `ApplicationReceived.v1`, so evidence reads it, a GitHub repository by its commits and any other link by the guarded
   * link reader (AIV-P1-076, AIV-P1-077); audited last as `evidence.link_added` with ids and `origin`, never the link
   * (AIV-P1-469). Admins and recruiters on the application's job (`ForbiddenError`, writing nothing). Throws
   * `IntakeError('application_not_found')`, `link_exists` when any arrival of the application already carries the
   * link, and `link_not_readable` when the application has neither a confirmed batch nor the applicant's consent, so the
   * worker would never read it (AIV-P1-104); each writes nothing.
   */
  addLink(ctx: WorkspaceContext, applicationId: string, url: string, origin: LinkOrigin): Promise<{ sourceId: string }>;
  /**
   * The links members added by hand to the application (AIV-P1-469), oldest first: the link, who added it and when, for
   * "Linked by {member} on {date}". The link is candidate personal data, for the profile page only. Every role with
   * `candidate.view` on the application's job (`ForbiddenError` otherwise); `IntakeError('application_not_found')`.
   */
  listAddedLinks(
    ctx: WorkspaceContext,
    applicationId: string,
  ): Promise<{ sourceId: string; url: string; addedBy: string; addedAt: Date }[]>;
  /**
   * The job's applicants, newest first, each with the source of their first arrival (AIV-P1-086). Every role with
   * `candidate.view`; hiring owners and interviewers on a granted job only. Throws `IntakeError('job_not_found')` for a
   * job the context cannot see (another workspace's, or not granted), revealing nothing about its applicants.
   */
  listApplicationsForJob(ctx: WorkspaceContext, jobId: string): Promise<ApplicationListItem[]>;
  /**
   * `listApplicationsForJob` for each of `jobIds` the context may see, by job id, in one read (AIV-P1-574). A job it
   * cannot see is left out, so nothing says it exists. `candidate.view` on each job.
   */
  listApplicationsForJobs(
    ctx: WorkspaceContext,
    jobIds: readonly string[],
  ): Promise<Map<string, ApplicationListItem[]>>;
  /**
   * Every application of the listed people in one read, in any job and stage, newest first (AIV-P2-139): the all-people
   * list's page of up to 100. Admins and recruiters (`candidate.view` with no job): hiring owners and interviewers get
   * `ForbiddenError`. Only this workspace's applications, under row-level security. Writes nothing.
   */
  listApplicationsOfPeople(ctx: WorkspaceContext, personIds: string[]): Promise<PersonApplication[]>;
  /**
   * Every file the person's applications came with and the job each came in on, oldest arrival first: the profile's CV
   * card names the job beside each CV (AIV-P1-707). `file.download`: admins and recruiters; hiring owners and
   * interviewers get `ForbiddenError`; a recruiter in a group sees only the files that came in on their jobs. Writes
   * nothing.
   */
  filesOfPerson(ctx: WorkspaceContext, personId: string): Promise<{ fileId: string; jobId: string }[]>;
  /**
   * The people with an application saved for later, or who applied themselves (AIV-P2-154). Admins and recruiters only.
   */
  listPersonIds(ctx: WorkspaceContext, which: PeopleFilter): Promise<string[]>;
  /**
   * The job's applications not yet assessed (stage `new` or `first_pass_done`), each with every arrival oldest first and
   * when it was submitted to a client, for the Inbox (AIV-P1-021). Same access and `IntakeError('job_not_found')` as
   * `listApplicationsForJob`. Writes nothing.
   */
  listNewApplications(ctx: WorkspaceContext, jobId: string): Promise<NewApplication[]>;
  /** `listNewApplications` for several jobs in one read: access and shape as `listApplicationsForJobs`. */
  listNewApplicationsForJobs(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, NewApplication[]>>;
  /**
   * How many applications the job has, from every source, without anyone removed or withdrawn (AIV-P1-782), for the job header's "Bring in candidates" stage
   * (AIV-P1-101). Same access and `IntakeError('job_not_found')` as `listApplicationsForJob`.
   */
  countApplications(ctx: WorkspaceContext, jobId: string): Promise<number>;
  /**
   * The people `countApplications` counts, for several jobs in one read, by opaque id; empty for a job with nobody.
   * Access as `listApplicationsForJobs`.
   */
  peopleOnJobs(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, ReadonlySet<string>>>;
  /**
   * The job's applications by source (AIV-P3-018): each source counts the applications that arrived through it, once
   * each however many times they were sent, so an application that arrived by two sources shows under both and the
   * counts can add up to more than `countApplications`; anyone removed or withdrawn is left out, as there. A source with none is absent (zero); a member's added work link (source `recruiter`) is not an arrival and is left out. Same access and
   * `IntakeError('job_not_found')` as `countApplications`. Writes nothing.
   */
  countApplicationsBySource(ctx: WorkspaceContext, jobId: string): Promise<Partial<Record<Source, number>>>;
  /**
   * The job's newest confirmed "Add CVs" add (AIV-P1-284): how many CVs it had and the people they were filed under
   * (fewer when CVs of one person merged), or null when the job has none. An add sent as several saves (their ids made by
   * `saveBatchId`, AIV-P2-166) is read whole: the same member's batches for the job with the same prefix. Same access and
   * `IntakeError('job_not_found')` as `listApplicationsForJob`. Writes nothing.
   */
  latestBatch(ctx: WorkspaceContext, jobId: string): Promise<{ cvs: number; personIds: string[] } | null>;
  /**
   * A person chooses who to interview from the job's ranking, after a preview (AIV-P1-114): each application moves to
   * stage `interview` and gets a Round 1 interview ("structured screen") with the member as interviewer, the
   * candidate's evidence gaps to investigate and no time yet ("Not scheduled yet"). One already at `interview` is
   * skipped and gets no second interview. One `application.stage_changed` audit entry per person (from and to stage,
   * job, interview id, the reason as note) is written last, in the caller's transaction. Nobody is contacted, and
   * nobody not chosen changes (AGENTS.md 1.5). Admins and recruiters on the job (`interview.schedule`; `ForbiddenError`
   * otherwise). Throws, writing nothing: `IntakeError` `reason_required` (empty or over `CHOICE_REASON_MAX` once
   * trimmed), `job_not_found` (another workspace's or an ungranted job), `not_on_job` (any application not of this
   * job); the interviews contract's refusals; a zod error for a malformed input. From the assistant (AIV-P1-247),
   * `options.connector` is recorded on each entry as `via: connector`, and `options.alongside` runs before the entries;
   * `options.interviewerUserIds` names whom it books.
   */
  chooseForInterview(
    ctx: WorkspaceContext,
    input: ChooseForInterviewInput,
    options?: ChooseOptions,
  ): Promise<ChooseForInterviewResult>;
  /**
   * A person moves applications out of the Inbox after a preview (AIV-P1-023): to `assessing` ("Assess fully") or
   * `in_pool` ("Save for later"). Only an application still `new` or `first_pass_done` moves; one withdrawn or
   * moved meanwhile is returned in `skipped`, unchanged. One `application.stage_changed` audit entry per move (from and
   * to stage, job, a fixed reason) is written last, in the caller's transaction. Nobody is contacted (AGENTS.md 1.5).
   * Admins and recruiters on every job involved (`application.triage`; `ForbiddenError` otherwise). Throws, writing
   * nothing: `IntakeError` `application_not_found` (another workspace's), `job_not_found` (an ungranted job); a zod
   * error for a malformed input.
   */
  moveFromInbox(ctx: WorkspaceContext, input: MoveFromInboxInput): Promise<MoveFromInboxResult>;
  /**
   * "Assess fully" for people already out of the Inbox (AIV-P2-160: "Re-assess", "Try again"): clears the hold on each
   * person's application to the job, writes `ApplicationReleased.v1` and audits it. Admins and recruiters; idempotent.
   * `moveFromInbox` to `assessing` does the same for those it moves.
   */
  release(
    ctx: WorkspaceContext,
    targets: readonly { candidateId: string; jobId: string }[],
  ): Promise<{ released: number }>;
  /**
   * "Assess fully" from the ranking or a profile (AIV-P2-161): `release`, and an application still `new` or
   * `first_pass_done` moves to `assessing`. Every audit entry is written last. Admins and recruiters; idempotent.
   */
  assessFully(
    ctx: WorkspaceContext,
    targets: readonly { candidateId: string; jobId: string }[],
  ): Promise<{ released: number }>;
  /**
   * A person takes applications off their jobs after a preview (AIV-P1-465): to `removed`, with a reason from
   * `REMOVAL_REASONS` ("Other" needs its text), stored with the stage left so a restore returns there. Only an
   * application at a `REMOVABLE` stage and in none of its job's decision packs moves; the rest are returned in
   * `skipped` (`chosen`, `pack`, `moved`), unchanged. Each removed application's open evidence request closes with it.
   * One `application.stage_changed` audit entry per removal (from and to stage, job, the reason) is written last, in the
   * caller's transaction. Nobody is contacted (AGENTS.md 1.5). Admins and recruiters on every job involved
   * (`application.triage`; `ForbiddenError` otherwise). Throws, writing nothing: `IntakeError` `reason_required`
   * ("Other" with no text), `application_not_found` (another workspace's), `job_not_found`; a zod error for a malformed
   * input.
   */
  removeFromJob(ctx: WorkspaceContext, input: RemoveFromJobInput): Promise<RemoveFromJobResult>;
  /**
   * Undo, or "Restore to job" (AIV-P1-465): each application still `removed` returns to the stage it was removed from;
   * any other is returned in `skipped`. A closed evidence request stays closed. Audited as `application.stage_changed`
   * with the reason `restored`, last. Same access and refusals as `removeFromJob`.
   */
  restoreToJob(ctx: WorkspaceContext, input: RestoreToJobInput): Promise<RestoreToJobResult>;
  /**
   * The demo seed's reset (`pnpm db:seed --reset`): deletes the workspace's applications, sources and batches. Admins.
   * Throws `IntakeError('not_synthetic')`, deleting nothing, unless the workspace is flagged synthetic. The flag is the
   * only check: applications carry no synthetic mark of their own, so it deletes every one in a flagged workspace.
   */
  purgeSyntheticApplications(ctx: WorkspaceContext): Promise<void>;
  /**
   * Starts importing a CSV or Excel file of candidates into a job (AIV-P1-103): the worker reads its header row next
   * (`SheetImportRequested.v1`). The caller has checked that `fileId` is the member's own clean `candidate_sheet`
   * upload. Admins and recruiters. Throws `IntakeError('job_not_found')`, writing nothing.
   */
  startSheetImport(ctx: WorkspaceContext, input: { jobId: string; fileId: string }): Promise<{ sheetImportId: string }>;
  /**
   * The member's own sheet import: its status, header row, the mapping (proposed until confirmed) and, once checked,
   * its rows (a person, or a row number and its problem with no value; `on_job` for a row whose email, ignoring case, is
   * already a person with an application on this job, AIV-P1-172). Another member's, or another workspace's, is
   * `IntakeError('sheet_not_found')`.
   */
  getSheetImport(ctx: WorkspaceContext, sheetImportId: string): Promise<SheetImportView>;
  /**
   * The recruiter's mapping; the worker then reads the rows and fetches their CV links. Nobody is added. Throws
   * `IntakeError` `invalid_mapping` (a column outside the header row, used twice, or Name or Email unset) or
   * `sheet_not_ready` (not waiting for a mapping).
   */
  confirmSheetMapping(ctx: WorkspaceContext, input: { sheetImportId: string; mapping: SheetMapping }): Promise<void>;
  /**
   * "Add N people to this job": every row with a name and a valid email whose person is not already on the job (checked
   * again here, AIV-P1-172), with source `spreadsheet`, under one batch and
   * its confirmation (`receiveBatch`, audited last). A row that matches two people (`match`) needs one of `choices`:
   * joined first, by candidates' `mergePeople` in the member's name, filed under the one they named, or left out
   * (AIV-P1-789). Throws `IntakeError` `sheet_not_ready` (not checked yet, already added, or nobody to add),
   * `SheetRowsChanged` with the rows whose choice is missing or no longer stands, and `receiveBatch`'s refusals, writing
   * nothing.
   */
  addSheetImport(
    ctx: WorkspaceContext,
    input: {
      sheetImportId: string;
      rightToProcessConfirmed: true;
      wordingKey: string;
      choices?: readonly RowChoice[] | undefined;
    },
  ): Promise<{ batchId: string }>;
  // A recruiter's one-time CV upload link for a job (AIV-P1-231, ADR-021 point 1), issued to ChatGPT or Claude.
  /**
   * Admins and recruiters (`candidate.create`; `ForbiddenError`): an opaque token for the context's member, workspace and
   * job, valid 30 minutes, stored as its hash only. Throws `IntakeError('job_not_found')` when the job is not visible.
   */
  issueUploadLink(ctx: WorkspaceContext, jobId: string): Promise<{ token: string; expiresAt: Date }>;
  /** The job of the context's member's link, unused and unexpired; null for any other token (not theirs, used, expired). */
  openUploadLink(ctx: WorkspaceContext, token: string): Promise<string | null>;
  /**
   * As `openUploadLink`, and uses it: call it in the transaction that confirms the link's batch, so a failed batch leaves
   * it unused. Of two concurrent calls only one gets the job.
   */
  useUploadLink(ctx: WorkspaceContext, token: string): Promise<string | null>;
  // An application's practical facts (AIV-P2-163): for a person to read, never a score (`facts-not-ranking`).
  /**
   * Replaces the application's practical facts (`practicalFactsSchema`; a zod error whose messages are i18n keys naming
   * the field, never the value). Each changed value records source `recruiter` (a member's save is never the
   * candidate's: hers come only through the composition's `recordCandidateFactsAsSystem`), who gave it (`ctx.userId`)
   * and when; unchanged, nothing is written or audited. Audited last as `application.facts.updated` with the job, the
   * source and the changed fields' names, never their values. Admins and recruiters on the application's job (`candidate.create`); hiring
   * owners, interviewers and anyone else get `ForbiddenError`, writing nothing. `IntakeError('application_not_found')`.
   * Triggers no assessment and publishes nothing.
   */
  setPracticalFacts(ctx: WorkspaceContext, applicationId: string, facts: PracticalFactsInput): Promise<void>;
  /**
   * The application's practical facts and who gave each, or null when none is recorded. Every role with
   * `candidate.view` on the application's job (`ForbiddenError` otherwise); `IntakeError('application_not_found')`.
   */
  getPracticalFacts(ctx: WorkspaceContext, applicationId: string): Promise<StoredPracticalFacts | null>;
  /**
   * The practical facts of the job's applications that have any, for the ranking's filters and the pack (AIV-P2-108,
   * AIV-P2-109). `candidate.view` on the job; a job the context cannot see is `IntakeError('job_not_found')`.
   */
  listPracticalFacts(ctx: WorkspaceContext, jobId: string): Promise<StoredPracticalFacts[]>;
}

/**
 * Who applied to what, for the worker in the consumer's workspace-scoped transaction `tx` (AIV-P1-027: evidence mapping
 * runs per candidate and job). Server-side only; never called with a workspace id from client input.
 */
export interface ApplicationReads {
  jobsForCandidate(tx: Tx, workspaceId: string, personId: string): Promise<string[]>;
  candidatesForJob(tx: Tx, workspaceId: string, jobId: string): Promise<string[]>;
  /** `candidatesForJob` for several jobs in one read, by job id; a job with none is absent (AIV-P1-574). */
  candidatesForJobs(tx: Tx, workspaceId: string, jobIds: readonly string[]): Promise<Map<string, Set<string>>>;
  /** Whether the person's application to the job was already submitted to a client (the first pass, AIV-P1-020). */
  submittedToClient(tx: Tx, workspaceId: string, personId: string, jobId: string): Promise<boolean>;
}
