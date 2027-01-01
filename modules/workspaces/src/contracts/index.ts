// The only public surface of @credalent/workspaces (ADR-002).
import type { Tx } from '@credalent/db/client';
import type { EventDefinition } from '@credalent/db/outbox';
import { z } from 'zod';
import type { MyWorkspace, Session, SwitchVia, WorkspaceContext as Context } from '../application/context.ts';
import type { ChangeRoleInput, CreateWorkspaceInput } from '../application/workspaces.ts';
import type { PreparedConfirmation } from '../application/confirmations.ts';
import type { Action, JobResource } from '../domain/permissions.ts';
import type { GrantJobAccessInput, SetJobOwnerInput } from '../application/clients.ts';
import type { companyPeopleUseCases } from '../application/companyPeople.ts';
import type { DirectorySearch, PendingApproval } from '../application/directory.ts';
import type { ChangeStatusInput, ExtendTrialInput } from '../application/status.ts';
import type { OperatorCreated, OperatorCreateInput } from '../application/operatorCreate.ts';
import type { HandOverView } from '../application/handOver.ts';
import type { OwnerReplacement, ReplaceOwnerInput } from '../application/ownerChange.ts';
import type { OwnerChange, OwnerChangeFacts } from '../domain/ownerChange.ts';
import type { CreateGroupInput, GroupTarget } from '../application/groups.ts';
import type { Group, JobChoice, WorkKind } from '../domain/groups.ts';
import type { Branding } from '../domain/branding.ts';
import type {
  ConnectorChange,
  SettingsPatch,
  TimeZoneChange,
  WorkspaceSettings,
  WorkWeekChange,
} from '../domain/settings.ts';
import type {
  InvitationView,
  InviteToJobInput,
  InviteMemberInput,
  InviteMembersInput,
  JobAccess,
} from '../application/invitations.ts';
import type { Invitation } from '../domain/invitation.ts';
import type { JoinAsker, WaitingRequest } from '../application/join.ts';
import type { JoinOffer } from '../domain/join.ts';
import type {
  AiCallEntry,
  AiCallUse,
  AiTokenUse,
  AssignableRole,
  Client,
  JobGrant,
  Member,
  PreparedInput,
  Role,
  Workspace,
  WorkspaceSummary,
  WorkspaceBellFact,
  WorkspaceStatusFact,
  WorkspaceType,
} from '../domain/workspace.ts';

export {
  AI_CALL_COUNTERS,
  AI_DAILY_TOKEN_BUDGET,
  ASSIGNABLE_ROLES,
  ROLES,
  LISTED_STATUSES,
  listedStatus,
  MEMBER_STATUSES,
  MIN_REASON_LENGTH,
  onTeam,
  STATUS_CHANGES,
  WORKSPACE_STATUSES,
  WORKSPACE_TYPES,
  WorkspaceError,
} from '../domain/workspace.ts';
export type { OperatorCreated, OperatorCreateInput };
export { TRIAL_LENGTH_DAYS, TRIAL_SEATS, trialDaysLeft } from '../domain/trial.ts';
export type {
  AiCallEntry,
  AiCallUse,
  AiTokenUse,
  AssignableRole,
  Client,
  JobGrant,
  ListedStatus,
  Member,
  MemberStatus,
  Role,
  StatusChange,
  Workspace,
  WorkspaceErrorCode,
  WorkspaceStatus,
  WorkspaceBellFact,
  WorkspaceStatusFact,
  WorkspaceSummary,
  WorkspaceType,
} from '../domain/workspace.ts';
export type { SupportAccessHooks } from '../application/supportAccess.ts';
export {
  hoursFrom,
  SUPPORT_ACCESS_HOURS,
  SUPPORT_SECTIONS,
  SUPPORT_REASON_MAX,
  SupportAccessError,
  supportReasonSchema,
} from '../domain/supportAccess.ts';
export type {
  SupportAccess,
  SupportAccessErrorCode,
  SupportAccessStatus,
  SupportSection,
} from '../domain/supportAccess.ts';
export type { ChangeStatusInput, ExtendTrialInput } from '../application/status.ts';
export type { HandOverHooks, HandOverView } from '../application/handOver.ts';
export type { OwnerReplacement, ReplaceOwnerInput } from '../application/ownerChange.ts';
export {
  OWNER_CHANGE_WAIT_DAYS,
  ownerChangeRefusal,
  type OwnerChange,
  type OwnerChangeFacts,
} from '../domain/ownerChange.ts';
export type { CreateGroupInput, GroupTarget } from '../application/groups.ts';
export { LEADER_ADDS } from '../domain/groups.ts';
export type { Group, JobChoice, Reach, WorkKind } from '../domain/groups.ts';
export { UNDO_DAYS, type HandOver } from '../domain/handOver.ts';
export {
  canExtend,
  extendedTrialEnd,
  MAX_TRIAL_EXTENSION_DAYS,
  TRIAL_EXTENSIONS,
  trialEnded,
} from '../domain/trial.ts';
export type { TrialExtension } from '../domain/trial.ts';
export type {
  InvitationView,
  InviteToJobInput,
  InviteMemberInput,
  InviteMembersInput,
  JobAccess,
} from '../application/invitations.ts';
export {
  INVITATION_WORDS_MAX,
  INVITATIONS_MAX,
  invitationExpiry,
  invitationState,
  invitesOwnerOf,
} from '../domain/invitation.ts';
export type { Invitation, InvitationChannel, InvitationState } from '../domain/invitation.ts';
export { companyDomain, isPublicEmailDomain, JOIN_REQUEST_DAYS } from '../domain/join.ts';
export type { JoinOffer, JoinRequest } from '../domain/join.ts';
export type { JoinAsker, WaitingRequest } from '../application/join.ts';
export { TeamImportError, type RowFix, type SendPrepared, type TeamImportView } from '../application/teamImport.ts';
export {
  LIST_ROLES,
  listPlaces,
  listRole,
  TEAM_IMPORT_KEEP_DAYS,
  TEAM_IMPORT_MAX,
  type ListedPerson,
  type ListRole,
  type NotSentReason,
  type PreparedEmails,
  type RowProblem,
} from '../domain/teamImport.ts';
export type { DirectorySearch, PendingApproval } from '../application/directory.ts';
export type { GrantJobAccessInput, SetJobOwnerInput } from '../application/clients.ts';
export {
  CONNECTOR_REASON_MAX,
  connectorChangeSchema,
  DEFAULT_SETTINGS,
  editableSettingsSchema,
  SETTING_BOUNDS,
  SettingsError,
  settingsPatchSchema,
  TIME_ZONES,
  timeZoneChangeSchema,
  WORK_WEEKS,
  workWeekChangeSchema,
} from '../domain/settings.ts';
export type {
  ConnectorChange,
  EditableSettings,
  NumberSetting,
  SettingsPatch,
  TimeZone,
  TimeZoneChange,
  WorkspaceSettings,
  WorkWeek,
  WorkWeekChange,
} from '../domain/settings.ts';
export {
  ACCENTS,
  BRAND_INK,
  BRAND_PRESETS,
  DEFAULT_ACCENT,
  brandColorSchema,
  brandForeground,
  brandingSchema,
  contrastRatio,
} from '../domain/branding.ts';
export type { Accent, Branding } from '../domain/branding.ts';
export {
  ForbiddenError,
  grantsCover,
  isAdmin,
  JOB_SCOPED_ROLES,
  // The map itself, read on the server to draw "What each role can do" from what is checked (AIV-P2-208).
  PERMISSIONS,
  JOBS_IN_REACH,
  missingJobRecord,
  recruits,
  SecondFactorRequiredError,
  WorkspacePausedError,
} from '../domain/permissions.ts';
export type { Action, JobResource } from '../domain/permissions.ts';
export type { MyWorkspace, Session, SwitchVia } from '../application/context.ts';
export type { PreparedConfirmation } from '../application/confirmations.ts';
export type { ChangeRoleInput, CreateWorkspaceInput } from '../application/workspaces.ts';

/** `{ userId, workspaceId, role, tx }`. Module repositories take this scoped `tx`, never the pool (AIV-P0-010). */
export type WorkspaceContext = Context<Tx>;
/**
 * Runs `work` in a short workspace-scoped transaction of its own, as the request's member (AIV-P1-169): a use case that
 * calls a model reads in one, asks with none open, and writes in another, so no pooled connection waits on the model.
 */
export type InWorkspace = <T>(work: (ctx: WorkspaceContext) => Promise<T>) => Promise<T>;

/**
 * The candidate site's way into a workspace (AIV-P3-008): an application from the apply form comes from no member, so it
 * runs as a fixed actor, not a person. Server-side only, for the one use case the apply form calls; never a way for a
 * request to name its own role.
 */
export interface CandidateSite {
  /**
   * Runs `work` in `workspaceId`'s scoped transaction with a context whose actor is `CANDIDATE_SITE_ACTOR` and whose role
   * is `recruiter` (the role the intake and candidates use cases need), so `authorize` still refuses new work while the
   * workspace is suspended, pending or rejected (`WorkspacePausedError`). `ForbiddenError` for a workspace that does not
   * exist. `workspace.synthetic` marks the people it creates (AGENTS.md 1.1). The caller has checked that the job is
   * published in this workspace.
   */
  inWorkspace<T>(
    workspaceId: string,
    work: (ctx: WorkspaceContext, workspace: { synthetic: boolean }) => Promise<T>,
  ): Promise<T>;
}

/** The audit actor of what the candidate site does on an applicant's behalf: opaque, never a member. */
export const CANDIDATE_SITE_ACTOR = '0190d4a2-0000-7000-8000-00000000ca51';

/** The actor of what a CV intake channel does with nobody at the screen (AIV-P2-167): opaque, never a member. */
export const CHANNEL_ACTOR = '0190d4a2-0000-7000-8000-00000000c4a1';

/**
 * Input plus output AI tokens per workspace and UTC day (`YYYY-MM-DD`), shared by every process (AIV-P0-033). The store
 * behind `@credalent/ai`'s daily budget; apps wire it into `createAiClient`. Server-side only: the workspace id comes from
 * the caller's checked context or job envelope, and each call runs in that workspace's scoped transaction.
 * Mirrors `@credalent/ai`'s `TokenBudgetStore` structurally, so this module needs no dependency on the AI package.
 */
export interface AiTokenBudget {
  /**
   * Tokens the workspace has spent on `day` (0 when it has made no call that day) and its daily budget in force: an
   * operator's override, or `AI_DAILY_TOKEN_BUDGET.default` (AIV-P2-038). One read, so the two agree.
   */
  spentToday(workspaceId: string, day: string): Promise<{ spent: number; limit: number }>;
  /** Adds `tokens` to the workspace's `day` in one atomic statement. */
  add(workspaceId: string, day: string, tokens: number): Promise<void>;
}

/**
 * The operator console's read of the AI ledger (AIV-P2-253, ADR-012 point 6), for `/ops` only, inside
 * withWorkspace(<that workspace>) as the app role: the rows from `sinceDay` (a UTC day) on. Callers check the
 * platformOperator policy first; nothing that assesses or ranks may call it (rule `ai-ledger-not-ranking`).
 */
export interface AiCallReads {
  useFor(workspaceId: string, sinceDay: string): Promise<AiCallUse>;
}

/**
 * The AI ledger (AIV-P2-252): each AI request's counts, summed per workspace, UTC day, task, template version and
 * deployment in `workspaces.ai_call_day`. Apps wire it into `createAiClient`; it mirrors `@credalent/ai`'s `AiLedger`
 * structurally, as `AiTokenBudget` does. Counts only, for the operator console: nothing that assesses or ranks reads it
 * (AGENTS.md 1.8, architecture rule `ai-ledger-not-ranking`).
 */
export interface AiCallLedger {
  /** Adds one request's counts to its day's row in one atomic statement, in the workspace's scoped transaction. */
  record(entry: AiCallEntry): Promise<void>;
}

/**
 * The operator console's workspace reads (ADR-012 point 6), for `/ops`, and the owner's one-off worker jobs (the
 * re-read job, AIV-P1-182, reads `listStatuses` only). Platform facts and counts, never a member, a client or candidate
 * data. Each workspace is read inside withWorkspace(<that workspace>) as the app role, under its unchanged tenant
 * policies; the list comes from the platform directory (workspace id and created date only). `/ops` callers check the
 * platformOperator policy first; a worker job is a declared `systemConsumer`.
 */
export interface WorkspaceDirectory {
  /** Workspaces whose name contains `query` (any case; empty matches all), newest first, and how many match. */
  listSummaries(search: DirectorySearch): Promise<{ total: number; summaries: WorkspaceSummary[] }>;
  /** One workspace's facts; null when there is no such workspace. */
  getSummary(workspaceId: string): Promise<WorkspaceSummary | null>;
  /** Workspaces waiting for approval, oldest first, each with its creator's opaque user id (AIV-P2-039). */
  listPending(): Promise<PendingApproval[]>;
  /** Every workspace's opaque id, status and created date, for the console home's counts (AIV-P2-051). */
  listStatuses(): Promise<WorkspaceStatusFact[]>;
  /** Every workspace's facts for the operator bell, oldest first, on one connection (AIV-P2-230). */
  listForBell(): Promise<WorkspaceBellFact[]>;
}

/**
 * The operator console's AI budget (AIV-P2-038, ADR-012), for `/ops` only. Each call runs inside
 * withWorkspace(<that workspace>) as the app role. Callers check the platformOperator policy first and pass the
 * operator's identity user id from the session.
 */
export interface AiBudgetConsole {
  /** The workspace's daily budget and its tokens on each of the `days` UTC days ending on `today`; null: no workspace. */
  usage(workspaceId: string, today: string, days: number): Promise<AiTokenUse | null>;
  /**
   * Sets the workspace's daily budget (`null`: back to the platform default) and records "ai_budget.changed" with the
   * old and new budget, the operator and the reason in the platform audit log and the workspace's, in the same
   * transaction. The database refuses a budget outside `AI_DAILY_TOKEN_BUDGET`'s bounds; `no_workspace` when there is
   * no such workspace. The next AI call reads it; calls in flight finish.
   */
  setDailyBudget(input: {
    operatorId: string;
    workspaceId: string;
    dailyBudget: number | null;
    reason: string;
  }): Promise<void>;
}

/**
 * One person of a confirmed list to invite (AIV-P2-211): the row's opaque id only, never the name or email. The worker
 * makes the invitation as whoever confirmed the send, after asking again whether they may.
 */
export const TeamInvitationRequestedV1 = {
  type: 'TeamInvitationRequested.v1',
  payload: z.strictObject({ rowId: z.uuid() }),
} satisfies EventDefinition<{ rowId: string }>;

/** Workspace ids come from the request context, never from client input (ADR-005). */
export interface WorkspacesContract {
  /** Creates the workspace, makes the creator its owner (ADR-029 point 10) and their active workspace, in one transaction. */
  createWorkspace(input: CreateWorkspaceInput): Promise<Workspace>;
  /** The user's active membership of the workspace; null when they are not a member, or are invited or removed. */
  getMembership(userId: string, workspaceId: string): Promise<Member | null>;
  /**
   * The owner and admins only. The owner's role never changes here and nobody is made owner (`forbidden`, ADR-029
   * point 10), a workspace without an owner keeps its last admin (`last_admin`), and the old owner keeps their role
   * while they can undo a hand-over (`undo_open`). Throws `WorkspaceError` (`forbidden`, `not_found`). `takesPlace` runs in the change's transaction, before
   * the write, when the new role uses a place and the old one did not (ADR-029 point 12); it throws to refuse.
   */
  changeRole(input: ChangeRoleInput, takesPlace?: (ctx: WorkspaceContext) => Promise<void>): Promise<void>;

  /** The owner and admins: the workspace's hand-over request and what the caller may do with it (AIV-P2-206). */
  getHandOver(ctx: WorkspaceContext): Promise<HandOverView>;
  /**
   * The owner only: asks one active admin to become the owner; `ForbiddenError` for anyone else, `undo_open` while the
   * old owner can still undo the last hand-over. Audited last.
   */
  askHandOver(ctx: WorkspaceContext, toUserId: string): Promise<void>;
  /**
   * The owner takes the request back, the asked admin says no, or the old owner gives up the undo of an accepted
   * hand-over. `ForbiddenError` for anyone else. Audited last.
   */
  endHandOver(ctx: WorkspaceContext): Promise<void>;
  /** The asked admin says yes: they become the owner, the old owner an admin, in one transaction. Audited last. */
  acceptHandOver(ctx: WorkspaceContext): Promise<void>;
  /** The old owner, within `UNDO_DAYS` of the hand-over: the two swap back. `ForbiddenError` otherwise. Audited last. */
  undoHandOver(ctx: WorkspaceContext): Promise<void>;

  /**
   * For the operator console, as the system (AIV-P2-205): the workspace's owner, its active admins and a change of owner
   * that waits, by opaque id (ADR-029 point 7). Callers check the platformOperator policy first. Null for no workspace.
   */
  ownerChangeFacts(workspaceId: string): Promise<OwnerChangeFacts | null>;
  /**
   * Two operators agreed to replace the workspace's owner, who has left, with one of its active admins (ADR-029 points
   * 6 and 10). Not a member action: callers check the platformOperator policy and the second person's agreement, and
   * pass both ids from the session and the request. Runs inside withWorkspace(<the workspace>) as the app role, under
   * the members lock. Nothing changes for `OWNER_CHANGE_WAIT_DAYS`, in which the owner can stop it: `alongside` queues
   * the owner's email in the transaction, and where none can be sent the change is refused (`owner_not_told`). Audited
   * last in the workspace's log and the platform log, ids and roles only; the reason is the entry's note. Throws
   * `WorkspaceError` (`reason_required`, `not_found`, `status_conflict`, `no_owner`, `not_admin`, `undo_open`,
   * `owner_change_waiting`, `owner_not_told`) and `ForbiddenError` when one person asked and agreed.
   */
  replaceOwner(
    input: ReplaceOwnerInput,
    alongside?: (tx: Tx, replacement: OwnerReplacement) => Promise<void>,
  ): Promise<OwnerReplacement>;
  /** The change that would replace the caller as owner, for "Stop this change"; null for anyone else. */
  getOwnerChange(ctx: WorkspaceContext): Promise<Pick<OwnerChange, 'toUserId' | 'applyAt'> | null>;
  /**
   * "Stop this change": only the owner it would replace; it is then never applied. `told` runs in the transaction with
   * the two operators' ids. Audited last in both logs. `ForbiddenError` for anyone else or when none waits.
   */
  stopOwnerChange(
    ctx: WorkspaceContext,
    told?: (change: Pick<OwnerChange, 'askedBy' | 'agreedBy'>) => Promise<void>,
  ): Promise<void>;
  /**
   * The worker's step, as the system: applies the change once its days have passed, re-checking both people and that
   * the workspace is active, or cancels it; once either way. Audited last in both logs.
   */
  applyOwnerChange(workspaceId: string): Promise<'none' | 'applied' | 'cancelled'>;

  /** Groups of people, clients and jobs (AIV-P2-214): all for the owner and admins, a leader's own (AIV-P2-216). */
  listGroups(ctx: WorkspaceContext): Promise<Group[]>;
  /** The groups the caller leads as a recruiter; empty for anyone else, so a page can ask without a refusal. */
  ledGroups(ctx: WorkspaceContext): Promise<Group[]>;
  /** How many groups each person is in, by user id: whoever may `listGroups`. */
  groupCounts(ctx: WorkspaceContext): Promise<Map<string, number>>;
  /**
   * `WorkspaceError`: `group_name`, `group_exists`, `not_found` (a person who is not an active member), `not_agency`
   * (a client in an in-house team), `group_clients_only` (a job in an agency), `client_not_found`, `group_target_taken`.
   */
  createGroup(ctx: WorkspaceContext, input: CreateGroupInput): Promise<Group>;
  renameGroup(ctx: WorkspaceContext, groupId: string, name: string): Promise<void>;
  /** Its people, clients and jobs stay in the workspace and belong to no group; its open invitations are revoked. */
  deleteGroup(ctx: WorkspaceContext, groupId: string): Promise<void>;
  /** `group_leader` unless the person is in the group and is the owner, an admin or a recruiter. */
  setGroupLeader(ctx: WorkspaceContext, groupId: string, userId: string): Promise<void>;
  /** The owner and admins; the group's leader too, for a recruiter or an interviewer (AIV-P2-216). */
  addGroupMember(ctx: WorkspaceContext, groupId: string, userId: string): Promise<void>;
  /** `group_leader` for the leader: another is chosen first. */
  removeGroupMember(ctx: WorkspaceContext, groupId: string, userId: string): Promise<void>;
  /** A client or a job is in one group at most (`group_target_taken`). */
  addGroupTarget(ctx: WorkspaceContext, groupId: string, target: GroupTarget): Promise<void>;
  removeGroupTarget(ctx: WorkspaceContext, groupId: string, target: GroupTarget): Promise<void>;
  /** The jobs a recruiter in a group can see, by id and client; null for anyone else (ADR-029 point 11). */
  jobsInReach(ctx: WorkspaceContext): Promise<JobResource[] | null>;
  /** Whether a member may interview on a job (ADR-029 point 11), for every job at once: admins and recruiters. */
  whoMayInterview(ctx: WorkspaceContext): Promise<(userId: string, job: JobResource) => boolean>;
  /**
   * Whether an active member may be given a leaving person's work (AIV-P2-213): a job as its hiring owner (owner, admin,
   * hiring owner), an interview or an evidence request (never a recruiter whose group keeps them off the job), a support
   * request (anyone). A hiring owner or interviewer given an interview needs its job granted. The owner and admins.
   */
  whoMayHold(ctx: WorkspaceContext): Promise<(userId: string, kind: WorkKind, job: JobResource | null) => boolean>;
  /** Before a new job is stored: a recruiter in a group keeps a job none of their groups holds (AIV-P2-215). */
  keepNewJob(ctx: WorkspaceContext, job: { jobId: string; clientId: string | null }): Promise<void>;
  /** A recruiter's per-job choices (AIV-P2-215): the owner and admins. */
  listJobChoices(ctx: WorkspaceContext, userId: string): Promise<{ jobId: string; choice: JobChoice }[]>;
  /** "Not on it", "Can look" or "Works on it" for one recruiter on one job; null lets their groups decide again. */
  setJobChoice(
    ctx: WorkspaceContext,
    input: { userId: string; jobId: string; choice: JobChoice | null },
  ): Promise<void>;
  /** Runs `fn` in the workspace's scoped transaction if the user is an active member; otherwise `ForbiddenError`. */
  withWorkspace<T>(session: Session, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>): Promise<T>;
  /** The context's workspace, read in its checked transaction. */
  getWorkspace(ctx: WorkspaceContext): Promise<Workspace | null>;
  /** The context's members, every status, read in its transaction. Callers authorise first. */
  listMembers(ctx: WorkspaceContext): Promise<Member[]>;
  /** Throws `ForbiddenError` unless the role allows `action`; job-scoped roles also need a grant on `resource`. */
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;

  // Workspace type, agency clients and job grants (AIV-P0-906). Each takes the request context, refuses with
  // `ForbiddenError` by role and with `WorkspaceError` by rule, and audits every write in the same transaction.
  /** Admins. Throws `has_clients` for an agency whose clients are not all archived. */
  setWorkspaceType(ctx: WorkspaceContext, type: WorkspaceType): Promise<void>;
  /** Admins and recruiters; archived clients included. */
  listClients(ctx: WorkspaceContext): Promise<Client[]>;
  /**
   * The client's name of a job the caller can see (`job.view` on it, so a job-scoped role needs its grant), or null.
   * `job` must be the caller's own loaded job record (id and client from the database), never request input.
   */
  clientName(ctx: WorkspaceContext, job: JobResource): Promise<string | null>;
  /** Admins and recruiters of an agency. Throws `not_agency`, `client_name` or `client_exists` (any letter case). */
  addClient(ctx: WorkspaceContext, name: string): Promise<Client>;
  /** Admins and recruiters. Throws `client_not_found`, `client_name` or `client_exists`. */
  renameClient(ctx: WorkspaceContext, clientId: string, name: string): Promise<void>;
  /** Admins and recruiters. Throws `client_not_found`. */
  archiveClient(ctx: WorkspaceContext, clientId: string): Promise<void>;
  /** Admins. The member must be an active hiring owner or interviewer (`grant_role`, `not_found`). Idempotent. */
  grantJobAccess(ctx: WorkspaceContext, input: GrantJobAccessInput): Promise<void>;
  /**
   * Admins and recruiters, when a job is saved with a hiring owner (AIV-P1-056): a hiring owner gets a grant on that job
   * (an admin needs none) and the previous owner loses theirs (a client grant they hold stays). Throws `owner_role`
   * unless the new owner is an active hiring owner or admin (AIV-P1-165). Audited as `job_access.granted` / `job_access.revoked`.
   */
  setJobOwner(ctx: WorkspaceContext, input: SetJobOwnerInput): Promise<void>;
  /** Admins and recruiters: holds the members until commit; first, before a job's row, by a change of its owner. */
  holdMembers(ctx: WorkspaceContext): Promise<void>;
  /** Admins. Takes effect on the member's next request. Idempotent. */
  revokeJobAccess(ctx: WorkspaceContext, grantId: string): Promise<void>;
  /** Admins and recruiters: every job grant in the workspace. */
  listJobGrants(ctx: WorkspaceContext): Promise<JobGrant[]>;

  // Workspace settings (AIV-P1-051). Read at call time: a change applies to what is issued after it; links,
  // invitations and sessions already issued keep the expiry they were issued with.
  /** Every member: the stored values over the approved defaults (a workspace that changed none gets every default). */
  getSettings(ctx: WorkspaceContext): Promise<WorkspaceSettings>;
  /**
   * Admins. Validates every value against `SETTING_BOUNDS` (`SettingsError`, "clientShareLinkDays must be between 1
   * and 30", nothing saved or audited), saves, and audits `workspace.settings_changed` with each changed key's old and
   * new value, last. Returns the settings now in force; a patch that changes nothing writes nothing.
   */
  updateSettings(ctx: WorkspaceContext, patch: SettingsPatch): Promise<WorkspaceSettings>;
  /**
   * Admins (`ForbiddenError` otherwise). Turns ChatGPT and Claude (the MCP connector, ADR-021 point 2) on or off; it is
   * off by default and no settings patch changes it. The reason is required (`SettingsError`, nothing saved or audited).
   * Audits `workspace.connector_enabled` or `workspace.connector_disabled` with the reason as the note, last. Returns the
   * settings now in force; a change to the current value writes nothing (AIV-P1-227).
   */
  setConnector(ctx: WorkspaceContext, change: ConnectorChange): Promise<WorkspaceSettings>;
  /**
   * Admins (`ForbiddenError` otherwise). Sets the work week the Interviews grid follows: `mon_fri` (what every workspace
   * has until changed), `sun_thu` or `seven`. A reason is required (`SettingsError`, nothing saved or audited). Audits
   * `workspace.settings_changed` with the old and new week and the reason as the note, last; no change writes nothing
   * (AIV-P1-354). Returns the settings now in force.
   */
  setWorkWeek(ctx: WorkspaceContext, change: WorkWeekChange): Promise<WorkspaceSettings>;
  /**
   * Admins (`ForbiddenError` otherwise). Sets the zone the workspace's times are shown in (one of `TIME_ZONES`, `Asia/Dubai`
   * until changed). Same reason, audit and no-change rules as `setWorkWeek` (AIV-P1-353). Returns the settings now in force.
   */
  setTimeZone(ctx: WorkspaceContext, change: TimeZoneChange): Promise<WorkspaceSettings>;
  /**
   * Admins (`ForbiddenError` otherwise). Keeps the Microsoft tenant whose admin approved Credalent's app, so the workspace's
   * Teams transcripts can be fetched (AIV-P2-100). Audits `workspace.teams_transcripts_allowed`, last.
   */
  allowTeamsTranscripts(ctx: WorkspaceContext, tenantId: string): Promise<WorkspaceSettings>;
  // A connector write tool's preview and confirm (AIV-P1-230, ADR-021 point 3). The caller authorises the tool's action.
  /**
   * Records a preview of `tool` with this input for the context's member; the opaque confirmationId, valid 10 minutes.
   * `forPerson` is stored only for a tool a person confirms in Credalent (AIV-P1-548), to be applied at their click:
   * opaque ids and what the recruiter typed, never candidate data.
   */
  prepareConfirmation(ctx: WorkspaceContext, tool: string, input: unknown, forPerson?: PreparedInput): Promise<string>;
  /**
   * The context's member's own confirmation awaiting their click, with whether it is still `open` (unused and
   * unexpired: a used one still names its assistant); null for anyone else's, another workspace's or a tool's the model
   * confirms. Reads only: the click uses it with `useConfirmation`. The caller authorises the tool's action.
   */
  readConfirmation(ctx: WorkspaceContext, id: string): Promise<PreparedConfirmation | null>;
  /**
   * True, and the confirmation is used, when `id` is the context's member's preview of `tool` with the same input
   * (`hashInput`), unused and unexpired; false with nothing written otherwise. Call it in the change's transaction, so a
   * change that fails leaves it unused. Of two concurrent calls only one gets true.
   */
  useConfirmation(ctx: WorkspaceContext, id: string, tool: string, input: unknown): Promise<boolean>;
  // Workspace branding (AIV-P2-077, ADR-016).
  /**
   * Every member: the workspace's name, its logo's file id (null: none) and its accent token name (`ink` by default).
   * Reads in `ctx.tx`, scoped to `ctx.workspaceId`, and checks no role: an email queued there reads it too (AIV-P2-078).
   */
  getBranding(ctx: Pick<WorkspaceContext, 'tx' | 'workspaceId'>): Promise<Branding>;
  /**
   * Admins (`ForbiddenError` otherwise). Validates (`SettingsError`, nothing saved or audited), saves the name, accent and
   * logo, and audits `workspace.settings_changed` with each changed key's old and new value, last. A save that changes
   * nothing writes nothing. The caller checks first that `logoFileId` is a clean `workspace_logo` file of this workspace.
   */
  saveBranding(ctx: WorkspaceContext, branding: Branding): Promise<Branding>;
  // Invitations and membership (AIV-P1-003, ADR-009). Each takes the request context except the two the invitee uses
  // before they are a member; every write is audited in the same transaction.
  /**
   * Admins. Stores the invitation (open for the `invitationDays` setting, default 7) and runs `alongside(invitation, token)` in the same transaction, before the
   * audit write: the caller queues the invitation email there with the link. Without it the channel is `link`: the admin
   * sends the returned token themselves (AIV-P1-205). Only the token's hash is kept.
   * Hiring owners and interviewers need jobs or clients (`jobs_required`), admins and recruiters take none
   * (`jobs_not_allowed`); a client must be the workspace's and not archived (`client_not_found`). Job ids are not
   * checked here: the caller passes only the workspace's jobs.
   */
  inviteMember(
    ctx: WorkspaceContext,
    input: InviteMemberInput,
    alongside?: (invitation: Invitation, token: string) => Promise<void>,
  ): Promise<{ invitation: Invitation; token: string }>;
  /**
   * Admins, "Add people" (AIV-P2-209): `inviteMember` for up to `INVITATIONS_MAX` addresses with one role, one set of
   * jobs and the inviter's words, all or none: every invitation, `alongside` for each (its email), then one
   * `member.invited` entry each, in the caller's transaction. `fresh` runs before anything is stored, only for a send
   * that is new: the caller refuses there (throws) for someone already on the team or for too few places. A second
   * send with the same `requestKey` makes and sends nothing and answers the first one's invitations with a null token.
   * Throws `invitations_invalid`, and what `inviteMember` throws. With `groupId` each person joins that group as they
   * accept (AIV-P2-216): its leader may send these too, for recruiters and interviewers and for the group's jobs only.
   */
  inviteMembers(
    ctx: WorkspaceContext,
    input: InviteMembersInput,
    alongside?: (invitation: Invitation, token: string) => Promise<void>,
    fresh?: () => Promise<void>,
  ): Promise<{ invitation: Invitation; token: string | null }[]>;
  /** Throws what `inviteMembers` throws for whoever may not make this invitation; writes nothing. For its preview. */
  assertMayInvite(
    ctx: WorkspaceContext,
    input: Omit<InviteMembersInput, 'emails' | 'requestKey' | 'title'>,
  ): Promise<void>;
  /**
   * Admins and recruiters: `inviteMember` with role hiring owner (AIV-P1-280, Add a job and the job header) or
   * interviewer (a guest interviewer, AIV-P1-281) and a grant to `jobId` only; `member.invited` records the job id and
   * `reason` as its note. The caller checks the job is the workspace's.
   */
  inviteToJob(
    ctx: WorkspaceContext,
    input: InviteToJobInput,
    alongside?: (invitation: Invitation, token: string) => Promise<void>,
  ): Promise<{ invitation: Invitation; token: string }>;
  /**
   * Admins and recruiters (AIV-P1-280): this job's hiring-owner invitations neither accepted nor revoked, expired ones
   * included, newest first. An expired one still reads "invited, not yet accepted": "Copy the link again" restarts it.
   */
  listJobInvitations(ctx: WorkspaceContext, jobId: string): Promise<Invitation[]>;
  /**
   * Admins and recruiters (AIV-P1-486): who can be put on a round of `job`: its active members who may interview on it,
   * and the guest interviewers invited to it who have not accepted yet and whose link is still open.
   */
  listJobInterviewers(ctx: WorkspaceContext, job: JobResource): Promise<{ members: Member[]; guests: Invitation[] }>;
  /**
   * Admins (AIV-P1-205). Replaces the link of an invitation neither accepted nor revoked: the old one opens nothing, the
   * expiry restarts, `invitation.link_reissued` is audited last, and the new token is returned once. Throws
   * `invitation_invalid` for an unknown, accepted or revoked invitation, or one of another workspace. With `jobId`,
   * admins and recruiters, for that job's hiring-owner invitation only (AIV-P1-280). `alongside` runs with the new
   * token before the audit write (the caller queues the email there, "Send again", AIV-P2-208) and makes the channel
   * `email`; without it the channel is `link`.
   */
  reissueInvitationLink(
    ctx: WorkspaceContext,
    invitationId: string,
    jobId?: string,
    alongside?: (invitation: Invitation, token: string) => Promise<void>,
  ): Promise<{ invitation: Invitation; token: string }>;
  /** Admins. Invitations neither accepted nor revoked, newest first, expired ones included. */
  /**
   * Places used (ADR-029 point 12): the owner, admins and recruiters on the team, paused ones too, and the open invitations to
   * those roles, which is what the members limit counts (AIV-P5-070). A count, so it authorises nothing.
   */
  seatsUsed(ctx: Pick<WorkspaceContext, 'tx' | 'workspaceId'>): Promise<number>;
  listInvitations(ctx: WorkspaceContext): Promise<Invitation[]>;
  /** Admins. The link stops working at once; an accepted or revoked invitation is left as it is. */
  revokeInvitation(ctx: WorkspaceContext, invitationId: string): Promise<void>;
  /** Public: the invitation behind a link and whether it is open; null when the link matches none. */
  findInvitation(token: string): Promise<InvitationView | null>;
  /**
   * The signed-in user, whose verified email must be the invited one (`invitation_email`), joins with the invited role
   * (the first admin of a workspace with no owner and no active admin joins as its owner)
   * and job grants (each audited; an archived client's is skipped) and lands in the workspace, in one transaction.
   * Throws `invitation_invalid`, `already_member`, or `WorkspacePausedError` while the workspace is not active.
   */
  acceptInvitation(
    user: { userId: string; email: string },
    token: string,
    /** Runs as the new member, in the acceptance's transaction, before its audit entry (AIV-P1-297). */
    alongside?: (ctx: WorkspaceContext, invitation: Invitation) => Promise<void>,
  ): Promise<{ workspaceId: string }>;

  // "Let colleagues join by themselves" (AIV-P2-218). Every write is audited in the same transaction, last. An `email`
  // is the signed-in person's own verified one, read from the identity module by the caller, never input.
  /**
   * The owner and admins: the domain whose people may ask (null: off) and the requests waiting, oldest first, each with
   * whether the person was on the team before and was removed.
   */
  getJoin(ctx: WorkspaceContext): Promise<{ domain: string | null; requests: WaitingRequest[] }>;
  /** The owner and admins: on for the domain of the caller's own `email`; `join_public_domain` for a public provider. */
  turnOnJoin(ctx: WorkspaceContext, email: string): Promise<void>;
  /** The owner and admins: the offer goes and every request still waiting ends. */
  turnOffJoin(ctx: WorkspaceContext): Promise<void>;
  /**
   * The owner and admins: yes, with a role (never owner: `ForbiddenError`) and its jobs. The caller claims the place and
   * checks the jobs are the workspace's; `emailOf` reads the person's address from identity, in this transaction, so
   * their invitations here are taken back. `join_request_invalid`, `already_member`, `jobs_required`, `jobs_not_allowed`,
   * `client_not_found`.
   */
  acceptJoinRequest(
    ctx: WorkspaceContext,
    requestId: string,
    access: JobAccess & { role: Role },
    emailOf: (userId: string) => Promise<string | null>,
  ): Promise<void>;
  /** The owner and admins: no. `join_request_invalid` for a request no longer waiting. */
  declineJoinRequest(ctx: WorkspaceContext, requestId: string): Promise<void>;
  /** The workspaces this person may ask to join, by the named read (ADR-005 point 4): only their own domain's. */
  joinOffers(asker: JoinAsker): Promise<JoinOffer[]>;
  /**
   * Stores one request, open for `JOIN_REQUEST_DAYS`; the person is not a member. `join_already_asked` while theirs
   * waits, and one `join_not_offered` for every other refusal, which never says why.
   */
  askToJoin(asker: JoinAsker, workspaceId: string): Promise<void>;
  /** The owner and admins: one person on the team, active or paused, and since when (AIV-P2-212); null for anyone else. */
  getTeamMember(ctx: WorkspaceContext, userId: string): Promise<(Member & { since: Date }) | null>;
  /**
   * The owner and admins: holds the members until commit and throws `WorkspaceError` unless the caller may change this
   * person: `not_found` outside this workspace, `forbidden` for the owner and for oneself (AIV-P2-212).
   */
  holdPerson(ctx: WorkspaceContext, userId: string): Promise<void>;
  /** Admins. The member's grants become exactly `access` (each change audited); next request onwards. */
  changeJobAccess(ctx: WorkspaceContext, userId: string, access: JobAccess): Promise<void>;
  /**
   * Admins. Removes the member, their grants and their active-workspace pointer here; refuses the owner
   * (`forbidden`), the last admin of a workspace without an owner (`last_admin`) and an old owner who can still undo
   * a hand-over (`undo_open`). Callers first clear the jobs the member owns (jobs `changeHiringOwner(ctx, job, null)`, as the
   * members page does), since this module does not know jobs.
   */
  removeMember(ctx: WorkspaceContext, userId: string): Promise<void>;
  /**
   * The owner and admins (AIV-P2-212): refuses this person here from their next request; their role, grants, groups and
   * place stay. Refused as `holdPerson`, `undo_open` as for a removal, and `access_changed` unless they are active.
   */
  pauseMember(ctx: WorkspaceContext, userId: string): Promise<void>;
  /** The owner and admins: ends a pause, with what they had. As `pauseMember`; `access_changed` unless they are paused. */
  resumeMember(ctx: WorkspaceContext, userId: string): Promise<void>;

  /**
   * The user's active workspace id, re-checked against their active memberships: a pointer to one they left moves to
   * their oldest other membership; null when they belong to none.
   */
  activeWorkspace(userId: string): Promise<string | null>;
  /**
   * The user's active memberships with name, type and role, oldest first, for the workspace switcher (AIV-P1-055): the
   * named cross-workspace read keyed on the user id (ADR-005 point 4, policy member_own_read). Not a member action:
   * callers pass the user id from the session only.
   */
  listMyWorkspaces(userId: string): Promise<MyWorkspace[]>;
  /** The workspaces the user's access is paused in (AIV-P2-212), id and name only, by the same named read. */
  listMyPausedWorkspaces(userId: string): Promise<{ id: string; name: string }[]>;
  /**
   * Re-checks membership; throws `ForbiddenError` and keeps the current active workspace when refused. The pointer is the
   * user's, not a device's (ADR-009): the browser and ChatGPT or Claude move together. Audited `workspace.switched` with
   * `via` (the app's switcher, or the connector's `switch_workspace`, AIV-P1-245).
   */
  switchWorkspace(session: Session, workspaceId: string, via?: SwitchVia): Promise<void>;

  // The demo seed (AIV-P0-031). Both throw `WorkspaceError('not_synthetic')` unless the workspace is flagged synthetic.
  /**
   * Admins. Adds the user as an active member with `role` and, when given, the title shown for them in the app
   * ("CPO, Payments"), without an invitation. Idempotent: an existing member keeps the title they have.
   */
  addSyntheticMember(ctx: WorkspaceContext, userId: string, role: AssignableRole, title?: string | null): Promise<void>;
  /** Admins. Deletes the workspace and its members, clients and grants; other modules purge first in `ctx.tx`. */
  purgeSyntheticWorkspace(ctx: WorkspaceContext): Promise<void>;

  /**
   * An operator suspends or reactivates a workspace (AIV-P2-037, ADR-012 point 7). Not a member action: callers check
   * the platformOperator policy first and pass the operator's id from the session. Runs inside withWorkspace(<the
   * workspace>) as the app role, never through an RLS bypass; `alongside` runs in that transaction (another module's
   * part of the change, through its contract), and both audit writes come last. Never deletes, hides or reorders a
   * candidate. Throws `WorkspaceError` (`reason_required`, `not_found`, `status_conflict`).
   */
  changeStatus(input: ChangeStatusInput, alongside?: (tx: Tx) => Promise<void>): Promise<void>;

  /**
   * An operator adds 7 or 14 days to a workspace's trial, 30 at most in all (AIV-P5-057). Callers check the
   * platformOperator policy first. Audited last in the workspace's and the platform log (`workspace.trial_extended`).
   * Throws `WorkspaceError` (`reason_required`, `not_found`, `no_trial`, `status_conflict`, `trial_cap`).
   */
  extendTrial(input: ExtendTrialInput): Promise<void>;
  /**
   * A workspace created for a customer from the console (AIV-P5-056): on trial, with no member and an invitation for its
   * first admin; `requestKey` is its id, so a second send does nothing (null). Callers check the operator policy.
   * Audited last in both logs (`workspace.created_by_operator`). Throws `WorkspaceError` (`name_taken`).
   */
  createForCustomer(
    input: OperatorCreateInput,
    alongside?: (created: OperatorCreated<Tx>) => Promise<void>,
  ): Promise<{ token: string; expiresAt: Date } | null>;
  /** Whether any workspace on the platform has this name, ignoring case. Callers check the operator policy. */
  workspaceNameTaken(name: string): Promise<boolean>;
  /** The places of the workspace's running trial (AIV-P5-056); null with no trial running or none set. */
  trialSeatLimit(ctx: Pick<Context<Tx>, 'tx' | 'workspaceId'>): Promise<number | null>;
}

export type { CompanyPeople, ResendInvitationInput, SignInHelpInput } from '../application/companyPeople.ts';
/**
 * A company's people for the operator console (AIV-P2-204, ADR-029 point 7), for `/ops` only: active members' opaque
 * user ids and workspace roles and the open invitations, "Help to sign in" and an invitation's "Send again". Each call
 * runs inside withWorkspace(<that workspace>) as the app role, under the unchanged tenant policies; no job, grant,
 * client or candidate is read. Callers check the platformOperator policy first and pass the operator's id from the
 * session; both writes are audited last in the workspace's log (as `operator`) and the platform log.
 */
export type CompanyPeopleConsole = ReturnType<typeof companyPeopleUseCases<Tx>>;
