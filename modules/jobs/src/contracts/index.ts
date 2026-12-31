// The only public surface of @credalent/jobs (ADR-002).
import type { Tx } from '@credalent/db';
import type { EventDefinition } from '@credalent/db/outbox';
import type { Action, WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import type { CatalogueVersionDetail, CatalogueVersionSummary } from '../application/catalogue-history.ts';
import type { DetectDomainInput, DomainDetection } from '../application/detect-domain.ts';
import type { ExtractedDetails } from '../application/extract-details.ts';
import type { DefinitionTarget, DefinitionView, Library, TemplateDraftCompetency } from '../application/library.ts';
import type {
  DefinitionInput,
  EvidencePolicy,
  EvidencePolicyInput,
  LibraryDefinition,
  RoleTemplate,
  TemplateInput,
} from '../domain/library.ts';
import type { RubricSkillView, RubricVersionSkills, SkillUpgradePreview } from '../application/rubric-skills.ts';
import type { FoundSkill, ListedLibrarySkill, ProposeSkillsInput, SkillsFound } from '../application/propose-skills.ts';
import type { CompetencyDraft, DraftInput } from '../application/draft-competencies.ts';
import type {
  ApproveOptions,
  ApprovedRubricNames,
  MustHaveNames,
  Connector,
  CreateJobInput,
  CreateJobWithDraftRubricInput,
  JobAccess,
  PublishJobInput,
  SaveRubricInput,
} from '../application/jobs.ts';
import type { CatalogueVersion, CompetencyCodeAnchors, CompetencyGuide } from '../domain/catalogue.ts';
import type { WorkspaceUse } from '../domain/catalogue-usage.ts';
import type { DraftEval, EvalRequestInput, EvalRunRecord } from '../domain/catalogue-eval.ts';
import type {
  CatalogueEditorView,
  DiscardDraftInput,
  DraftCompetencyInput,
  DraftFamilyInput,
  DraftHintInput,
  DraftJobTypeInput,
  DraftPackInput,
  DraftRegionInput,
  DraftRoleFamilyInput,
  DraftSkillInput,
  DraftPlatformCompetencyInput,
  AddSkillAliasInput,
  EntryStateInput,
  PublishDraftInput,
  RetireEntryInput,
} from '../domain/catalogue-draft.ts';
import type {
  Competency,
  DeskJob,
  Job,
  JobDetails,
  JobHeader,
  JobStage,
  PublicListing,
  Rubric,
  RubricApproval,
  RubricToApprove,
  RubricVersion,
} from '../domain/job.ts';
import type { NewProposalInput, RejectProposalInput, SkillProposal } from '../domain/skill-proposals.ts';
import type { ApplyCompetency } from '../domain/apply.ts';
import type { PublicJob, PublicJobLookup } from '../domain/public-job.ts';
import type {
  AppealableDecision,
  AppealDecisionInput,
  AppealOutcome,
  ListingFlag,
  ModerationDecisionInput,
} from '../domain/moderation.ts';

export { competencyUseKey, dependents, mergeUse, NO_USE } from '../domain/catalogue-usage.ts';
export type { CatalogueUse, Use, WorkspaceUse } from '../domain/catalogue-usage.ts';
export {
  canMoveEntry,
  CATALOGUE_KEY,
  codeAnchorsOf,
  competencyGuide,
  ENTRY_STATES,
  ENTRY_TRANSITIONS,
  isArchived,
  isOffered,
  isRegionalHint,
  FALLBACK_JOB_TYPE,
  jobTypeLabel,
  nameKey,
  jobTypeChoices,
  offeredJobTypes,
  offFamily,
  packForJobType,
  roleLabel,
} from '../domain/catalogue.ts';
export { SENIORITY_LEVELS, SENIORITY_TRACKS, senioritySchema } from '../domain/seniority.ts';
export type { Seniority, SeniorityLevel, SeniorityTrack } from '../domain/seniority.ts';
export type {
  CatalogueCompetency,
  CatalogueContent,
  CatalogueFamily,
  CatalogueHint,
  CatalogueJobType,
  CataloguePack,
  CatalogueRegion,
  CatalogueVersion,
  CodeAnchors,
  CompetencyCodeAnchors,
  CompetencyGuide,
  EntryState,
  JobTypeDefault,
  Labels,
  LevelDescriptions,
  PackForJobType,
  PlatformCompetency,
} from '../domain/catalogue.ts';
export {
  assertFairSkill,
  CatalogueError,
  MAX_DEFAULTS,
  competencyStatus,
  discardDraftSchema,
  draftCompetencySchema,
  draftFamilySchema,
  draftHintSchema,
  draftJobTypeSchema,
  draftPackSchema,
  draftRegionSchema,
  draftRoleFamilySchema,
  draftSkillSchema,
  draftPlatformCompetencySchema,
  addSkillAliasSchema,
  skillStatus,
  platformCompetencyStatus,
  familyStatus,
  isHintNewInDraft,
  isNewInDraft,
  isRegionNewInDraft,
  jobTypeStatus,
  packStatus,
  publishDraftSchema,
  entryStateSchema,
  retireEntrySchema,
} from '../domain/catalogue-draft.ts';
export {
  PROFICIENCY_FRAMEWORK,
  PROFICIENCY_LEVELS,
  PROFICIENCY_LEVEL_KEYS,
  proficiencyKey,
} from '../domain/proficiency.ts';
export type { ProficiencyLevel, ProficiencyLevelKey } from '../domain/proficiency.ts';
export {
  IMPORTANCE_LEVELS,
  LINK_ROLES,
  SKILL_CATEGORIES,
  findSkillDuplicate,
  linkKey,
  nearestSkills,
  normaliseAlias,
  resolveSkill,
} from '../domain/skills.ts';
export type {
  CatalogueSkill,
  LinkRole,
  SkillAlias,
  SkillCategory,
  SkillLevels,
  SkillLink,
  SkillMatch,
} from '../domain/skills.ts';
export {
  DEFINITION_KINDS,
  DEFINITION_MODES,
  LibraryError,
  NEVER_ASKED,
  POLICY_KINDS,
  TEMPLATE_COMPETENCIES_MAX,
  TEMPLATE_SKILLS_MAX,
  DEFAULT_POLICY,
  definitionInputSchema,
  evidencePolicySchema,
  resolveDefinition,
  templateInputSchema,
} from '../domain/library.ts';
export type {
  DefinitionField,
  DefinitionInput,
  EvidencePolicyInput,
  TemplateInput,
  DefinitionKind,
  DefinitionMode,
  DefinitionRef,
  EvidencePolicy,
  LibraryErrorCode,
  FieldSource,
  Levels,
  LibraryDefinition,
  ResolvedDefinition,
  RoleTemplate,
  TemplateCompetency,
  TemplateSkill,
} from '../domain/library.ts';
export type {
  DefinitionTarget,
  DefinitionView,
  Library,
  LibraryEntry,
  TemplateDraftCompetency,
} from '../application/library.ts';
export { EXCERPT_MAX, ProposalError, newProposalSchema, rejectProposalSchema } from '../domain/skill-proposals.ts';
export type {
  NewProposalInput,
  ProposalStatus,
  RejectProposalInput,
  SkillProposal,
} from '../domain/skill-proposals.ts';
export { catalogueDiff, diffCounts } from '../domain/catalogue-diff.ts';
export {
  CATALOGUE_FILE_KIND,
  FILE_SCOPES,
  catalogueFile,
  catalogueFileSchema,
  fieldPath,
  type CatalogueFile,
  type FileGroup,
  type FileScope,
} from '../domain/catalogue-file.ts';
export { CatalogueImportError } from '../application/catalogue-import.ts';
export type { CatalogueChange, DiffField, DiffGroup } from '../domain/catalogue-diff.ts';
export type {
  CatalogueEditorView,
  CatalogueErrorCode,
  CatalogueField,
  DiscardDraftInput,
  DraftCompetencyInput,
  DraftFamilyInput,
  DraftHintInput,
  DraftJobTypeInput,
  DraftPackInput,
  DraftRegionInput,
  DraftRoleFamilyInput,
  DraftSkillInput,
  DraftPlatformCompetencyInput,
  AddSkillAliasInput,
  EditorCompetency,
  EditorHint,
  EditorVersion,
  EntryStateInput,
  EntryStatus,
  PublishDraftInput,
  RetireEntryInput,
} from '../domain/catalogue-draft.ts';
export {
  APPROVAL_REASON_MAX,
  approvesAs,
  COMPETENCY_ORIGINS,
  COMPETENCY_TYPES,
  WORK_PATTERNS,
  DEADLINE_KINDS,
  JOB_STAGES,
  approvalListing,
  JobError,
  JobClosedError,
  assertJobOpen,
  PUBLIC_DESCRIPTOR_MAX,
  REASON_MAX,
  rebalanceWeights,
  RETURN_NOTE_MAX,
  RUBRIC_STATUSES,
} from '../domain/job.ts';
export type {
  Competency,
  Contract,
  DeadlineKind,
  DeskJob,
  Job,
  JobDetails,
  ApprovalListing,
  JobErrorCode,
  JobHeader,
  JobStage,
  NextAction,
  NextDeadline,
  PayBand,
  PublicListing,
  Rubric,
  RubricApproval,
  RubricToApprove,
  RubricState,
  RubricStatus,
  RubricVersion,
  WorkPattern,
} from '../domain/job.ts';
export type {
  ApprovedRubricNames,
  Connector,
  CreateJobInput,
  CreateJobWithDraftRubricInput,
  JobAccess,
  PublishJobInput,
  SaveRubricInput,
} from '../application/jobs.ts';
export type {
  CompetencyDraft,
  DraftedCompetency,
  DraftInput,
  SuggestedCompetency,
} from '../application/draft-competencies.ts';
export type { DetectDomainInput, DomainDetection } from '../application/detect-domain.ts';
export type { ExtractedDetails } from '../application/extract-details.ts';
export { HISTORY_PAGE_SIZE, SEED_ACTOR } from '../application/catalogue-history.ts';
export type { CatalogueVersionDetail, CatalogueVersionSummary } from '../application/catalogue-history.ts';
export { evalAllowsPublish, evalRequestSchema } from '../domain/catalogue-eval.ts';
export type { DraftEval, EvalRequestInput, EvalRunRecord } from '../domain/catalogue-eval.ts';
export type { ApplyCompetency } from '../domain/apply.ts';
export { SLUG, toPublicJobJson } from '../domain/public-job.ts';
export {
  APPLICATIONS_TIME_ZONE,
  applicationsNotice,
  applicationsState,
  dayAsDate,
  dayIn,
} from '../domain/applications.ts';
export type { ApplicationDays, ApplicationsState } from '../domain/applications.ts';
export { indexableJobs, jobPosting, listingAsksToPay, offeredToSearch } from '../domain/seo.ts';
export { listedLines, protectedLines, PROTECTED_TRAITS, type ProtectedLine } from '../domain/fair-wording.ts';
export {
  APPEAL_OUTCOMES,
  appealDecisionSchema,
  appealSchema,
  MODERATION_DECISIONS,
  moderationDecisionSchema,
  shownFlagsSchema,
} from '../domain/moderation.ts';
export type {
  AppealableDecision,
  AppealDecisionInput,
  AppealOutcome,
  ListingFlag,
  ModerationDecision,
  ModerationDecisionInput,
} from '../domain/moderation.ts';
export type { PublicJob, PublicJobLookup } from '../domain/public-job.ts';

/**
 * Written to `jobs.outbox` in the transaction that approves a rubric version (AIV-P1-014), and sent to the `assessment`
 * queue: it is what starts assessment for the job (AIV-P1-031). Strict and opaque ids only (AGENTS.md 1.2, 3.1); the
 * envelope carries the workspace id and the time.
 */
export const RubricApprovedV1 = {
  type: 'RubricApproved.v1',
  payload: z.strictObject({ jobId: z.uuid(), rubricVersionId: z.uuid(), supersededVersionId: z.uuid().nullable() }),
} satisfies EventDefinition<{ jobId: string; rubricVersionId: string; supersededVersionId: string | null }>;

/**
 * Written to `jobs.outbox` when a scoring guide is sent to the job's hiring owner for their approval (AIV-P2-179), so
 * they are told. Opaque ids only.
 */
export const RubricSubmittedV1 = {
  type: 'RubricSubmitted.v1',
  payload: z.strictObject({ jobId: z.uuid(), rubricVersionId: z.uuid() }),
} satisfies EventDefinition<{ jobId: string; rubricVersionId: string }>;

/**
 * Written to `jobs.outbox` when a person turns the code reading on for a job (AIV-P1-194), and sent to the `evidence`
 * queue. Opaque ids only.
 */
export const JobCodeReadingOnV1 = {
  type: 'JobCodeReadingOn.v1',
  payload: z.strictObject({ jobId: z.uuid() }),
} satisfies EventDefinition<{ jobId: string }>;

/**
 * Written to `jobs.outbox` in the transaction that reopens a closed job (AIV-P1-747), so its applicants are mapped (or,
 * with evidence mapping off, scored) with the evidence recorded while it was closed. Opaque ids only.
 */
export const JobReopenedV1 = {
  type: 'JobReopened.v1',
  payload: z.strictObject({ jobId: z.uuid() }),
} satisfies EventDefinition<{ jobId: string }>;

/** Written to `jobs.outbox` in the transaction that lists a job on the candidate site (AIV-P1-015). Opaque ids only. */
export const JobPublishedV1 = {
  type: 'JobPublished.v1',
  payload: z.strictObject({ jobId: z.uuid() }),
} satisfies EventDefinition<{ jobId: string }>;

/** Written to `jobs.outbox` in the transaction that takes a job off the candidate site (AIV-P1-015). */
export const JobUnpublishedV1 = {
  type: 'JobUnpublished.v1',
  payload: z.strictObject({ jobId: z.uuid() }),
} satisfies EventDefinition<{ jobId: string }>;

/**
 * Written to `jobs.outbox` when an operator asks for an eval run on the catalogue draft (AIV-P2-048), and sent to the
 * `jobs` queue, whose worker job runs it. The run's id only; the envelope's workspace is the fixed eval scope, no real
 * workspace's.
 */
export const CatalogueEvalRequestedV1 = {
  type: 'CatalogueEvalRequested.v1',
  payload: z.strictObject({ runId: z.uuid() }),
} satisfies EventDefinition<{ runId: string }>;

/**
 * Every call takes the request context from `WorkspacesContract.withWorkspace` and runs in its scoped transaction,
 * so the workspace id never comes from client input (ADR-005). Hiring owners and interviewers reach only the jobs
 * they are granted, in the repository and in row-level security (ADR-005 point 6). Role checks go through the
 * workspaces `authorize`; refusals throw `ForbiddenError`, rule failures `JobError`.
 */
export interface JobsContract {
  /**
   * Admins and recruiters. A client id must be one of the workspace's clients that is not archived; a hiring owner gets
   * a grant on the job (`changeHiringOwner`'s rule). Audited; `connector` is the assistant ("Claude") and MCP tool when
   * the job came through the connector (AIV-P1-230), recorded as `via: connector`, `client` and `tool`.
   */
  createJob(ctx: WorkspaceContext, input: CreateJobInput, connector?: Connector): Promise<Job>;
  /**
   * Admins and recruiters (AIV-P1-010): the job and rubric version 1 as a draft, with its competencies, in one
   * transaction. Weights that do not total 100 are rebalanced proportionally; a competency with no name, a weight
   * outside 1–100 or a level outside 1–5 throws `JobError` and nothing is stored. Nothing is assessed from a draft.
   * Audited as `job.created`, with the version id. With a `requestId` a save already used, it returns that save's job
   * and version 1 and writes nothing (AIV-P1-481).
   */
  /** Whether the save with this request id already made its job (AIV-P1-481). Access as `createJobWithDraftRubric`. */
  savedForRequest(ctx: WorkspaceContext, requestId: string): Promise<boolean>;
  createJobWithDraftRubric(
    ctx: WorkspaceContext,
    input: CreateJobWithDraftRubricInput,
  ): Promise<{ job: Job; rubricVersion: RubricVersion }>;
  /**
   * Admins (AIV-P1-056, AIV-P1-097): sets the job's hiring owner (null: none). The new owner gets a grant on the job,
   * the previous one loses theirs (a client grant stays). `reason` goes into the audit entries; `alongside` runs in the
   * transaction before the final `job.hiring_owner_changed` audit write and receives the job with its new owner. Throws
   * `ForbiddenError`, `JobError('not_found')`, the workspaces module's `WorkspaceError('owner_role')` when the owner
   * is not an active hiring owner or admin, and `JobClosedError` for a new owner on a closed job (AIV-P1-725).
   */
  changeHiringOwner(
    ctx: WorkspaceContext,
    jobId: string,
    ownerId: string | null,
    options?: { reason?: string; alongside?: (changed: Job) => Promise<void> },
  ): Promise<void>;
  /**
   * The new member accepting a one-job hiring-owner invitation (AIV-P1-297), in the acceptance's transaction: makes them
   * the job's hiring owner when it has none and is not closed (true), otherwise changes nothing (false).
   * `job.accept_owner` (a hiring owner granted the job; anyone else `ForbiddenError`). Audited
   * `job.hiring_owner_changed` with the inviter as actor and the invitation id. Only the accept flow calls it.
   */
  assignInvitedOwner(
    ctx: WorkspaceContext,
    jobId: string,
    from: { invitationId: string; invitedBy: string },
  ): Promise<boolean>;
  /**
   * Admins and recruiters (AIV-P1-067): moves the job to `stage`; the same stage does nothing. Any stage past "defining
   * rubric" needs an approved rubric (`JobError('stage_needs_rubric')`). Audited as `job.stage_changed`. A closed job is
   * refused (`JobClosedError`, AIV-P1-766): `reopenJob` is the only way back.
   */
  changeStage(ctx: WorkspaceContext, jobId: string, stage: JobStage): Promise<void>;
  /**
   * Admins and recruiters on the job (`job.change_stage`, AIV-P1-206): closes it with a reason (1 to 500 characters,
   * else `JobError('reason')`), keeping the stage it closes from; a published job is unpublished in the same
   * transaction. Audited as `job.closed` with the reason as the note. Closing a closed job writes nothing. `alongside`
   * runs once the job's row is locked and before the close (AIV-P1-517): what else the close ends (requests, links), so
   * the job's audit entry stays last.
   */
  closeJob(ctx: WorkspaceContext, jobId: string, reason: string, alongside?: () => Promise<void>): Promise<void>;
  /**
   * Holds the job's row until commit (`FOR SHARE`) and throws `JobClosedError` for a closed job (AIV-P1-517): a send
   * calls it so a concurrent close either waits for the send, whose link it then revokes, or the send sees it closed.
   */
  holdOpen(ctx: WorkspaceContext, jobId: string): Promise<void>;
  /**
   * Returns a closed job to the stage it closed from, with a reason (AIV-P1-206) and the day applications close
   * (AIV-P1-725): `YYYY-MM-DD`, null for no limit, left out keeps the job's. `JobError('application_close_past')` for a
   * past day, `application_days_order` for one before the open day. Audited as `job.reopened` with the day.
   * Writes `JobReopened.v1`, so what the job missed while closed is mapped (AIV-P1-747).
   */
  reopenJob(ctx: WorkspaceContext, jobId: string, reason: string, applicationsCloseOn?: string | null): Promise<void>;
  /**
   * Admins and recruiters on the job (`job.edit_details`, AIV-P1-207): corrects its title (required, else
   * `JobError('title')`), description and location. Never changes the rubric; a published listing shows the change.
   * Audited as `job.details_updated` with the changed fields' names only (comma-joined); an unchanged submit writes nothing.
   * With application days (AIV-P3-017, `validApplicationDays`), a change is audited as `job.application_dates_changed`
   * with the days before and after; a past close day is allowed here (it closes applications at once).
   */
  updateJobDetails(ctx: WorkspaceContext, jobId: string, details: JobDetails): Promise<void>;
  /** The job, or null when it does not exist or the context's job scope does not reach it. Every role. */
  getJob(ctx: WorkspaceContext, jobId: string): Promise<Job | null>;
  /**
   * Of `jobIds`, those the context may see, by id, each authorised for `action` (AIV-P1-574): what the other modules'
   * batched reads check their jobs with, in one query. A job of another workspace, or outside the context's job scope,
   * is left out, so nothing says it exists. Keyed by the stored id, in lower case; `ForbiddenError` when one is visible and the role may not take `action`.
   */
  jobsFor(ctx: WorkspaceContext, action: Action, jobIds: readonly string[]): Promise<Map<string, JobAccess>>;
  /**
   * The approved rubric's version id and competency names of each of `jobIds` the context may see, by job id, in one
   * query; a job with none is absent. Every role; job-scoped roles for their granted jobs only.
   */
  listApprovedRubrics(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, ApprovedRubricNames>>;
  /**
   * The mandatory competencies of each job's approved rubric, with the names and aliases of the skills required under
   * each (AIV-P2-159), by job id; a job with none is absent. Access as `listApprovedRubrics`.
   */
  listMustHaveTerms(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, MustHaveNames[]>>;
  /** `listMustHaveTerms` over every competency of the approved rubric, mandatory or not (AIV-P2-155). */
  listCompetencyTerms(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, MustHaveNames[]>>;
  /** The jobs the context may see, oldest first. Every role; job-scoped roles get their granted jobs only. */
  listJobs(ctx: WorkspaceContext): Promise<Job[]>;
  /** The Jobs list rows: `listJobs` with each job's rubric state, next action, and what is not yet available. */
  listJobsForDesk(ctx: WorkspaceContext): Promise<DeskJob[]>;
  /** The job page header (AIV-P1-011), or null when the job does not exist or the context's job scope does not reach it. */
  getJobHeader(ctx: WorkspaceContext, jobId: string): Promise<JobHeader | null>;
  /**
   * Every rubric version of the job with its competencies, newest first, for the rubric page and its approval history
   * (AIV-P1-012). Null as `getJob`. Every role that may view the job.
   */
  listRubricVersions(ctx: WorkspaceContext, jobId: string): Promise<Rubric[] | null>;
  /**
   * The skills each rubric version of the job requires (AIV-P1-560), newest first, each with the catalogue version and
   * library revision it is pinned to. An approved or superseded version reads the snapshot taken when it was approved,
   * never today's master data. Null as `getJob`; every role that may view the job. Nothing here scores a skill.
   */
  listRubricSkills(ctx: WorkspaceContext, jobId: string): Promise<RubricVersionSkills[] | null>;
  /**
   * What "Upgrade to version N" would change for the approved rubric's skills (renamed, deprecated or archived, level
   * text changed, newly linked); null with no skills or on the newest version. Writes nothing. Admins and recruiters
   * (`rubric.edit`).
   */
  previewSkillUpgrade(ctx: WorkspaceContext, jobId: string): Promise<SkillUpgradePreview | null>;
  /**
   * The person's confirmed upgrade: a new draft version with the approved one's competencies and skills on the newest
   * catalogue version, needing its own approval; the approved one stays in force. `reason` 1 to 500 characters
   * (`JobError('reason')`). `JobError('skill_upgrade')` with nothing to upgrade to, `skill_upgrade_open` while a version
   * is open. `toVersion` is the catalogue version the person previewed: `skill_upgrade_stale` when a newer one is
   * published since, and nothing is written. Audited `rubric.skills_upgraded` with the reason as its note.
   */
  confirmSkillUpgrade(ctx: WorkspaceContext, jobId: string, toVersion: number, reason: string): Promise<RubricVersion>;
  /** What assessment reads: the approved version and its competencies, or null when none is approved. */
  getApprovedRubric(ctx: WorkspaceContext, jobId: string): Promise<Rubric | null>;
  /**
   * What levels 1, 3 and 5 of each competency look like in code (AIV-P1-190), from the catalogue version the rubric
   * version was seeded from; competencies without anchors are left out. Every role that may view the job. Throws
   * `JobError('not_found')` when the version or its job is not visible to the context; `authorize` refuses a role
   * without `job.view`.
   */
  codeAnchorsFor(ctx: WorkspaceContext, rubricVersionId: string): Promise<CompetencyCodeAnchors[]>;
  /**
   * What the catalogue says about each competency of a rubric version (AIV-P1-557): its level descriptions and
   * indicators, and its job type's code anchors, from the catalogue version it was seeded from; competencies with none
   * are left out. Guidance a reviewer reads: it never reaches a score. Access and errors as `codeAnchorsFor`.
   */
  competencyGuidesFor(
    ctx: WorkspaceContext,
    rubricVersionId: string,
  ): Promise<{ competencyId: string; name: string; guide: CompetencyGuide }[]>;
  /**
   * Admins and recruiters. Edits the version not yet approved in place (back to draft) or starts the next version;
   * the approved version stays in force. One open version per job: editing resumes it. With no change note given, it is
   * written from the changes to the approved version (AIV-P1-013). `base` is the copy the editor opened; a save from an
   * older copy throws `JobError('stale')` and changes nothing. Throws `JobError` (`weights_total` "Weights must total
   * 100%.", `level`, …). A closed job is refused (`JobClosedError`, AIV-P1-725), here and when a version is
   * sent, approved or returned.
   */
  saveRubric(ctx: WorkspaceContext, jobId: string, input: SaveRubricInput): Promise<RubricVersion>;
  /**
   * Admins and recruiters: a draft goes to the hiring owner for approval, recorded as sent by the caller; the approved
   * version stays in force. Returns the version as sent. `alongside(sent)` runs in the same transaction before the audit
   * write: the caller queues the approval email there (AIV-P1-014). Audited.
   */
  submitRubric(
    ctx: WorkspaceContext,
    rubricVersionId: string,
    alongside?: (sent: RubricVersion) => Promise<void>,
  ): Promise<RubricVersion>;
  /**
   * An admin or recruiter on the job approves its open version (a draft directly), or the job's own hiring owner a
   * version sent to them (AIV-P1-014, ADR-014), audited with `actingAs`: the previous approved version becomes superseded
   * and RubricApproved.v1, which starts assessment, is written to the outbox in the same transaction. Anyone else throws
   * `ForbiddenError`. `revision` is the copy the approver read: an older one throws `JobError('stale')`; a version that
   * cannot be approved (already approved, superseded) `version_status`.
   * `options.alongside` runs in the same transaction before the audit write: the caller queues the decision email there.
   * `reason` is required: the approver's own words (AIV-P1-165), trimmed, then 1 to 500 characters, or `JobError('approve_reason')`
   * before any write, recorded as the audit entry's note (AIV-P2-132).
   * `options.keepOffJobsPage` hides the job in the same transaction (`job.publish`); `options.evidenceShown` lets candidates
   * read each competency's evidence, which the approver saw in the preview, and does nothing
   * for a client's job (AIV-P1-781).
   */
  approveRubric(
    ctx: WorkspaceContext,
    rubricVersionId: string,
    reason: string,
    options?: ApproveOptions,
  ): Promise<void>;
  /**
   * As `approveRubric`, but returns the version with a note of 1 to 1,000 characters (`JobError('return_note')`); the
   * approved version stays in force. Audited with the note.
   */
  returnRubric(
    ctx: WorkspaceContext,
    rubricVersionId: string,
    note: string,
    revision?: number,
    alongside?: () => Promise<void>,
  ): Promise<void>;
  /**
   * The recruiter's desk (AIV-P1-014): per visible job, the version awaiting approval and any approved in the past
   * week, oldest job first; none awaiting on a closed job (AIV-P1-725). Every role;
   * job-scoped roles get their granted jobs only.
   */
  listRubricApprovals(ctx: WorkspaceContext): Promise<RubricApproval[]>;
  /**
   * My desk's "Rubrics to approve" (AIV-P1-084, ADR-014): per job, its open draft or returned version, which an admin
   * or recruiter approves directly, oldest job first, none of a closed job. Empty for every other role.
   */
  listRubricsToApprove(ctx: WorkspaceContext): Promise<RubricToApprove[]>;
  /**
   * Admins and recruiters: what the candidate site would show (the allow-listed listing, from the approved rubric),
   * for the publish preview. Null when no rubric version is approved.
   */
  getPublicListing(ctx: WorkspaceContext, jobId: string): Promise<PublicListing | null>;
  /**
   * Admins and recruiters. Needs an approved rubric (`JobError` `rubric_not_approved`). Writes JobPublished.v1 to the
   * outbox in the same transaction. Audited. With application days (AIV-P3-017): a close day already past is refused
   * (`JobError('application_close_past')`), and a change is audited as `job.application_dates_changed` too.
   */
  publishJob(ctx: WorkspaceContext, jobId: string, input: PublishJobInput): Promise<void>;
  /**
   * Admins and recruiters. Unpublishing an unpublished job does nothing. Writes JobUnpublished.v1 to the outbox in the
   * same transaction; applications already received stay where they are. Audited.
   */
  unpublishJob(ctx: WorkspaceContext, jobId: string): Promise<void>;
  /**
   * Hides the job from the candidate site (AIV-P1-668): off /jobs, the list API and the sitemap in the same transaction;
   * its link and application days stay, so the page (noindex) and apply form still open. `job.publish`. Audited
   * `job.hidden`; hiding twice writes nothing.
   */
  hideJob(ctx: WorkspaceContext, jobId: string): Promise<void>;
  /**
   * The job needs the candidate's own code read (AIV-P1-194), or not. `rubric.edit`, on an open job. Audited. Turning
   * it on writes JobCodeReadingOn.v1, which reads the applicants already there.
   */
  setCodeReading(ctx: WorkspaceContext, jobId: string, on: boolean): Promise<void>;
  /** Shows a hidden job again, listed at once when it is open and approved. `job.publish`. Audited `job.shown`. */
  showJob(ctx: WorkspaceContext, jobId: string): Promise<void>;
  /**
   * Deletes every job of the workspace with its rubrics and listings, for the demo seed's reset (AIV-P1-065); the
   * workspaces purge follows in the same `ctx.tx` and its `workspace.purged` audit entry covers these deletes too.
   * Admins. Throws `JobError('not_synthetic')`, deleting nothing, unless the workspace and every job in it is synthetic.
   */
  purgeSyntheticJobs(ctx: WorkspaceContext): Promise<void>;
  /**
   * Hides every public listing of the workspace from the candidate site, or shows them again (AIV-P2-037), keeping
   * whether each is open. Only for the operator's status change, inside its withWorkspace(<workspace>) `tx`.
   */
  pausePublicListings(tx: Tx, workspaceId: string, paused: boolean): Promise<void>;
}

/**
 * "Draft competencies" (AIV-P1-008). Saves nothing and reads nothing from the database. `workspaceId` is only whose
 * daily AI budget pays: the caller must have authorised `job.create` in that workspace first, and must not hold a
 * workspace transaction open across the model call.
 */
export interface CompetencyDrafting {
  /**
   * The competencies the description states, each citing it, and whether a line asking for something that is not a
   * skill was left out. Throws `@credalent/ai`'s `BudgetExceeded`, `AiUnavailable`,
   * or (an answer rejected twice) `SchemaMismatch`, `UncitedOutput` or `InvalidCitation`.
   */
  draftCompetencies(workspaceId: string, input: DraftInput, catalogue: CatalogueVersion): Promise<CompetencyDraft>;
}

/**
 * "Detect the job's industry" (AIV-P1-063). Saves nothing and reads nothing from the database; the same rules for
 * `workspaceId` as `CompetencyDrafting`.
 */
export interface DomainDetecting {
  /**
   * The hiring company's likely industry from `catalogue`'s packs, or `none`, and the job's regions from its regions,
   * each citing the description or the location; pass the published version. An answer the citation contract rejects
   * twice (a domain not in the catalogue, a quote not in the job's text) is `none`. Throws `@credalent/ai`'s
   * `BudgetExceeded` or `AiUnavailable`.
   */
  detectDomain(workspaceId: string, input: DetectDomainInput, catalogue: CatalogueVersion): Promise<DomainDetection>;
}

/**
 * "Read the job's details" (AIV-P1-670): the title, company, location and work mode a job description states. Saves nothing
 * and reads nothing from the database; the same rules for `workspaceId` as `CompetencyDrafting`.
 */
export interface DetailsExtracting {
  /**
   * Each fact the description states with its quote, or null when it does not (never guessed). Throws `@credalent/ai`'s
   * `BudgetExceeded`, `AiUnavailable`, or (an answer rejected twice) `SchemaMismatch`, `UncitedOutput` or `InvalidCitation`.
   */
  extractDetails(workspaceId: string, description: string): Promise<ExtractedDetails>;
}

/**
 * The catalogue (ADR-013): job types, regions, domain packs and regional hints, one version for all. Platform data with
 * no workspace and no personal data, so it needs no session. Everything outside `/ops` reads only the latest published
 * version (point 15); a key is validated against it at every trust boundary (point 7).
 */
export interface CatalogueReads {
  /** The latest published version, retired entries flagged. Throws when the read fails. */
  getPublishedCatalogue(): Promise<CatalogueVersion>;
}

/**
 * The catalogue editor (AIV-P2-045, ADR-013 points 3 to 6, 11, 14): one open draft that every operator edits. For
 * `/ops` only: each call takes the operator id from `platformOperator()`, never from the form, and only
 * server/operator.ts calls the writes (architecture rule `operator-only-writes`). Writes validate their input with zod
 * (a `ZodError` before anything is read), name the draft revision they read, and throw `CatalogueError`: `stale` (with
 * who saved last) when the draft moved on, `no_draft`, `not_found`, and the rule refusals. Each writes its
 * `audit.platform_entry` last in its transaction. Nothing changes what recruiters see until `publishDraft` (AIV-P2-049).
 */
export interface CatalogueEditor {
  /** The latest published version and the open draft (null when none), competencies with their positions. */
  getEditor(): Promise<CatalogueEditorView>;
  /** "Start a draft": copies the latest published version. `draft_open` when one is open. `catalogue.draft_opened`. */
  openDraft(operatorId: string): Promise<void>;
  /**
   * Adds a pack (`previousKey` null) or edits its English label; its key only while it is new in the draft
   * (`key_fixed`), never to a key the draft holds (`key_taken`). `catalogue.entry_added` / `catalogue.entry_edited`.
   */
  saveDraftPack(operatorId: string, input: DraftPackInput): Promise<void>;
  /**
   * Adds (`position` null) or edits a pack competency, always desirable. Refused: empty evidence
   * (`evidence_required`), a retired entry (`entry_retired`), a name or meaning naming an employer or where someone is
   * from (`fairness_employer`, `fairness_origin`), a job type the draft does not offer, core outside applies-to, more
   * than 4 core per job type in the pack (`core_limit`), a retired pack (`pack_retired`).
   */
  saveDraftCompetency(operatorId: string, input: DraftCompetencyInput): Promise<void>;
  /**
   * Adds (`adding`) or edits a job type: English label, evidence text, its default competencies (platform competencies
   * by key with weight, level and type; their names become its starters) and its place in the Add a job list. Refused:
   * a key any version holds (`key_taken`, retired keys included), weights not totalling 100 (`weights_total`), a
   * competency named twice (`link_twice`) or not offered (`link_target`), a retired job type (`entry_retired`).
   * `catalogue.entry_added` / `catalogue.entry_edited` (AIV-P2-047, AIV-P1-683).
   */
  saveDraftJobType(operatorId: string, input: DraftJobTypeInput): Promise<void>;
  /**
   * Adds (`position` null) or edits a pack's regional hint for one region (AIV-P2-046), always desirable: the
   * competency's rules without core, after a residency rule (`fairness_residency`: never where someone lives, is from
   * or holds papers for). An unknown or retired region is `not_found`.
   */
  saveDraftHint(operatorId: string, input: DraftHintInput): Promise<void>;
  /**
   * Adds a region (`previousKey` null) or edits its English label (AIV-P2-059); its key only while it is new in the
   * draft (`key_fixed`), never to a key the draft holds (`key_taken`). A label or key reading as a residency, an origin
   * or an employer is `fairness_region`. `catalogue.entry_added` / `catalogue.entry_edited`.
   */
  saveDraftRegion(operatorId: string, input: DraftRegionInput): Promise<void>;
  /**
   * Adds (`adding`) or edits a job family's English label (AIV-P1-556). Refused: a key the draft holds (`key_taken`),
   * an archived family (`entry_retired`). `catalogue.entry_added` / `catalogue.entry_edited`.
   */
  saveDraftFamily(operatorId: string, input: DraftFamilyInput): Promise<void>;
  /**
   * Places a job type, as a role, in a family (AIV-P1-556). Refused: an unknown role (`not_found`), an archived one
   * (`entry_retired`), a family that is unknown, a draft or archived (`family`). `catalogue.entry_edited`.
   */
  saveDraftRoleFamily(operatorId: string, input: DraftRoleFamilyInput): Promise<void>;
  /**
   * Adds (`adding`) or edits a skill with its aliases and links to competencies (AIV-P1-558). Refused: a key the draft
   * holds (`key_taken`), an archived skill (`entry_retired`), a repeated alias (`alias_taken`), an alias context that is
   * not an offered family (`family`), a competency linked twice (`link_twice`), a link to a competency the draft does
   * not hold (`link_target`), a name that reads like another skill's name or alias without a `duplicateReason`
   * (`duplicate`), and the fairness rules. With `proposalId` it approves that review-queue proposal in the same save.
   * `catalogue.entry_added` / `catalogue.entry_edited`, then `skill_proposal.approved`.
   */
  saveDraftSkill(operatorId: string, input: DraftSkillInput): Promise<void>;
  /**
   * Adds (`adding`) or edits a platform competency with its linked skills (AIV-P1-683). Refused: a key the draft holds
   * (`key_taken`), a name another platform competency has (`name_taken`), an archived one (`entry_retired`), a skill
   * linked twice or not in the catalogue (`link_twice`, `link_target`), a name reading like a kit competency without a
   * `duplicateReason` (`duplicate`), and the fairness rules. A rename carries its job types and skill links along.
   */
  saveDraftPlatformCompetency(operatorId: string, input: DraftPlatformCompetencyInput): Promise<void>;
  /**
   * Merges a pending review-queue proposal into a skill: its name becomes an alias (AIV-P1-558). `not_found` for an
   * unknown skill or a proposal no longer pending; `alias_taken` when the skill already reads that way.
   * `catalogue.entry_edited`, then `skill_proposal.merged`.
   */
  addSkillAlias(operatorId: string, input: AddSkillAliasInput): Promise<void>;
  /**
   * Retires a pack, competency, job type, region or regional hint a published version holds (`catalogue.entry_retired`), or removes one new in
   * this draft (`catalogue.entry_removed`); a new job type a pack entry applies to is not removed (`job_type_in_use`).
   * Returns which.
   */
  retireDraftEntry(operatorId: string, input: RetireEntryInput): Promise<'retired' | 'removed'>;
  /**
   * Moves an entry along its lifecycle with a reason (AIV-P1-555): draft, published, deprecated, archived (restored
   * only to draft, AIV-P2-244); `bad_state` for a move not allowed. A restore or publish is refused as
   * `restore_family`, `restore_kit`, `default_competency`, `core_limit` or `live_duplicate` while what the entry rests on
   * is not available. Audited with the reason (`catalogue.entry_edited`).
   */
  setEntryState(operatorId: string, input: EntryStateInput): Promise<void>;
  /**
   * "Run the eval" (AIV-P2-048, ADR-013 point 12): starts a run on the draft's current content and queues its worker
   * job (`CatalogueEvalRequested.v1`). `eval_running` while another run on the draft is running.
   * `catalogue.eval_requested`.
   */
  requestEval(operatorId: string, input: EvalRequestInput): Promise<void>;
  /**
   * The open draft's eval state (null when no draft is open): `passed` only when the latest run passed on the draft's
   * current content hash; an edit since makes it `stale`. The console home reads it too (AIV-P2-051); publish requires
   * `evalAllowsPublish` (AIV-P2-049).
   */
  getDraftEval(): Promise<DraftEval | null>;
  /** The live version's eval state (AIV-P2-136): `passed` only on its current content. */
  getLiveEval(): Promise<DraftEval>;
  /**
   * The saves above, each live at once (AIV-P2-136): `version` is the published version the page showed (`stale`
   * otherwise); a new version is published with the change, no eval gate, `catalogue.published` last.
   */
  // shortcut: openDraft, publishDraft, discardDraft, getDraftEval and the draft saves have no screen since save went
  // live (AIV-P2-136), nor do the region and hint saves (AIV-P2-137); remove them with their tests once the owner confirms drafts are not coming back.
  // Each takes an optional `alongside(tx)`, run in the save's transaction before its writes: another module's guard on
  // the save (a second person's agreement, AIV-P2-200); throwing there saves nothing. `importCatalogue` (AIV-P1-567)
  // sends every definition of a catalogue file through its own save in one new version, with the operator's reason; a
  // refused entry (`CatalogueImportError`) saves nothing. `previewCatalogueImport` is what it would change, nothing saved.
  live: import('../application/catalogue-live.ts').LiveEditor;
  /** The newest eval runs of every draft, newest first (at most 50). */
  listEvalRuns(): Promise<EvalRunRecord[]>;
  /**
   * "Publish version N" (AIV-P2-049, ADR-013 point 13): the draft as the page showed it becomes the latest published
   * version with the operator, time and reason (10 to 500 characters), in one transaction; readers get it on their next
   * request. Refused: `stale`, `no_draft`, `eval_required` (the latest run did not pass on the draft's current content,
   * checked here, never taken from the client), `no_changes`. `catalogue.published` with the reason and change counts.
   */
  publishDraft(operatorId: string, input: PublishDraftInput): Promise<void>;
  /**
   * "Discard draft" (AIV-P2-049): deletes the draft as the page showed it; its eval runs stay with no version, so their
   * tokens still count against the day's eval budget. Refused: `stale`, `no_draft`, `eval_running`.
   * `catalogue.draft_discarded`.
   */
  discardDraft(operatorId: string, input: DiscardDraftInput): Promise<void>;
  /**
   * Page `page` (from 1, `HISTORY_PAGE_SIZE` a page) of the published versions, newest first, each with its publisher,
   * reason, change counts against the version before (null for the first) and its last eval run's status (AIV-P2-050).
   * Platform metadata only. A `ZodError` for a page that is not a positive integer.
   */
  listVersions(page: number): Promise<{ total: number; rows: CatalogueVersionSummary[] }>;
  /** Published version `version` with its entries and its diff against the version before; null when none has it. */
  getVersion(version: number): Promise<CatalogueVersionDetail | null>;
}

/**
 * The skills review queue (AIV-P1-558). Listing and rejecting are for /ops only (behind `platformOperator()`); approving
 * is `CatalogueEditor.live.saveDraftSkill` with a `proposalId` and merging is `live.addSkillAlias`, because both change
 * the catalogue. `proposeSkills` is the intake: the system's, with no operator and no workspace.
 */
export interface SkillReview {
  /** Pending proposals, oldest first. */
  listPending(): Promise<SkillProposal[]>;
  /** One proposal, pending or decided; null when there is none. */
  getProposal(id: string): Promise<SkillProposal | null>;
  /**
   * Rejects a pending proposal with the operator's reason (10 to 500 characters). `ProposalError` `not_found` or
   * `not_pending`. `skill_proposal.rejected`.
   */
  rejectProposal(operatorId: string, input: RejectProposalInput): Promise<void>;
  /**
   * Files the assistant's proposals as pending (AIV-P1-558): a name that already resolves to an offered skill or
   * already waits is left out, the rest keep their excerpt (at most `EXCERPT_MAX` characters) and the nearest existing
   * skills. Nothing proposed is a skill, and nothing here reads or stores a workspace, a job or a person. Returns how
   * many were filed.
   */
  proposeSkills(proposals: readonly NewProposalInput[]): Promise<number>;
}

/**
 * The workspace library (AIV-P1-559, ADR-013 amendment): a workspace's own competencies, skills, role templates and
 * evidence policy on top of the platform catalogue. Every call takes the request context from
 * `WorkspacesContract.withWorkspace` and runs in its scoped transaction, so the workspace id never comes from client
 * input and another workspace's rows are never visible (ADR-005). Reads are for admins and recruiters
 * (`library.read`); a hiring owner or interviewer, even granted a job, is refused (`ForbiddenError`). Writes are
 * the admin's (`library.manage`; a recruiter gets `ForbiddenError`), audited and counted in the library revision,
 * which a job pins when it is created. Refusals by rule throw `LibraryError`. Nothing here writes the platform catalogue.
 */
export interface WorkspaceLibrary {
  /**
   * The platform's offered skills and competencies resolved with the workspace's definitions (each field with where it
   * came from), the workspace's private ones, its role templates and evidence policy. What a job picks a private skill from.
   */
  getLibrary(ctx: WorkspaceContext): Promise<Library>;
  /** The role templates' ids and names, for "Start from a template" in Add a job. */
  listTemplates(ctx: WorkspaceContext): Promise<{ id: string; name: string }[]>;
  /** One definition by its id, or by the platform entry it names, beside that entry; null (404) when the workspace holds none and the platform has none. */
  getDefinition(ctx: WorkspaceContext, target: DefinitionTarget): Promise<DefinitionView | null>;
  /**
   * Makes a definition (`extends`, `overrides` or `new`) or changes the one `input.id` names, whose kind, mode and key
   * stay as stored. `LibraryError`: `invalid`, `key_taken`, `platform_not_found`, `not_found` and
   * `negative_indicators` ("Negative indicators cannot be removed") for an override that drops one.
   */
  saveDefinition(ctx: WorkspaceContext, input: DefinitionInput): Promise<LibraryDefinition>;
  /** Removes a definition; `LibraryError('in_use')` while a template names a private one. */
  deleteDefinition(ctx: WorkspaceContext, id: string): Promise<void>;
  getTemplate(ctx: WorkspaceContext, id: string): Promise<RoleTemplate | null>;
  /** Makes or changes a role template; every competency and skill it names must be offered or be a private one (`template_ref`). */
  saveTemplate(ctx: WorkspaceContext, input: TemplateInput): Promise<RoleTemplate>;
  deleteTemplate(ctx: WorkspaceContext, id: string): Promise<void>;
  /** A template's competencies as Add a job's draft rows; nothing is saved or approved. Null when there is no such template. */
  templateDraft(
    ctx: WorkspaceContext,
    id: string,
  ): Promise<{ name: string; competencies: TemplateDraftCompetency[]; skipped: number } | null>;
  savePolicy(ctx: WorkspaceContext, input: EvidencePolicyInput): Promise<EvidencePolicy>;
}

/**
 * "Propose skills from a job description" (AIV-P1-558): reads the description against the catalogue's offered skills and
 * files each skill it states that the catalogue lacks in the operator's review queue. Never changes the catalogue; the
 * description is the only text sent, and nothing about a workspace, job or person is stored. Returns each drafted
 * competency's group of skills, stated (cited) and suggested (AIV-P1-696), and how many names were filed. A rejected
 * answer finds nothing.
 */
export interface SkillProposing {
  proposeFromDescription(
    workspaceId: string,
    input: ProposeSkillsInput,
    catalogue: Pick<CatalogueVersion, 'version' | 'skills'>,
    library?: readonly ListedLibrarySkill[],
  ): Promise<SkillsFound>;
}
export type { FoundSkill, ListedLibrarySkill, ProposeSkillsInput, SkillsFound };
export type { MustHaveNames };
export type { RubricSkillView, RubricVersionSkills, SkillUpgradePreview };
export {
  askedByCompetencies,
  levelConflicts,
  REQUIREMENT_SOURCES,
  SKILL_REQUIREMENTS_MAX,
} from '../domain/rubric-skills.ts';
export type { RequirementSource, SkillChange, SkillRequirement } from '../domain/rubric-skills.ts';

/**
 * The candidate site's reads (AIV-P3-002). No workspace and no session: every call runs as the aivera_public database
 * role, which can read the public columns of published jobs and nothing else. Results carry no weight, client name,
 * candidate, score or id; public responses still go out through `publicJobJson`.
 */
export interface PublicJobsContract {
  /** Every open job taking applications now (AIV-P3-017), newest first. */
  listPublicJobs(): Promise<PublicJob[]>;
  /**
   * The job at this slug now: open, closed to applications (with the job), no longer open, or null when no job ever had
   * it or its applications open later.
   */
  findPublicJob(slug: string): Promise<PublicJobLookup>;
}

/** What the apply form needs of a published job, read on the server only (AIV-P3-008): never sent to the browser. */
export type ApplyTarget = {
  workspaceId: string;
  jobId: string;
  title: string;
  /** The listing's public words for the employer, never its name. */
  descriptor: string;
  /** The two competencies the job weighs most, without their weights. */
  competencies: ApplyCompetency[];
  /** How many competencies the approved rubric has, for "reviewed against the six competencies". */
  competencyCount: number;
};

/** A published job whose close day has passed (AIV-P3-017): the day, for "Applications for this job closed on …". */
export type ApplicationsClosed = { closedOn: string };

/**
 * The candidate site's apply form's read (AIV-P3-008). No session: the slug's workspace is found as aivera_public, then
 * the job and its approved rubric are read in that workspace's scoped transaction. `ApplicationsClosed` once its close
 * day has passed; null for a slug no open job has, one whose applications open later, or a job with no approved rubric.
 * The ids are for the server's use in the same request and never reach the browser.
 */
export interface ApplyReads {
  findApplyTarget(slug: string): Promise<ApplyTarget | ApplicationsClosed | null>;
}

/**
 * The operator console's job count (ADR-012 point 6), for `/ops` only: a number per workspace, never a job's fields.
 * Runs inside withWorkspace(<that workspace>) as the app role. Callers check the platformOperator policy first.
 */
export interface JobCounts {
  /** Every job of the workspace, any stage; 0 for an unknown workspace. */
  countJobs(workspaceId: string): Promise<number>;
}

/**
 * Which catalogue definitions a workspace's jobs use (AIV-P1-555), for `/ops` only: counts keyed by the catalogue's own
 * keys, never a job's title; the workspace's rubric names stay on the server and only catalogue names come out of `mergeUse`. Runs inside withWorkspace(<that workspace>) as the app role. Callers
 * check the platformOperator policy first and add the workspaces up with `mergeUse`.
 */
export interface CatalogueUsageReads {
  /** `platformCompetencies`: the catalogue's competency names, so only those are counted by name. */
  workspaceUse(workspaceId: string, platformCompetencies: readonly string[]): Promise<WorkspaceUse>;
}

/** A published listing a rule flagged and no person has decided yet (#530): its public words only, and the owner's id. */
export type FlaggedListing = {
  jobId: string;
  /** The job's creator, the owner who is told the decision (an opaque identity user id). */
  ownerUserId: string;
  title: string;
  postedAt: Date;
  flags: ListingFlag[];
};

/** An owner's appeal no person has decided yet (AIV-P5-062). The user ids are opaque and never shown. */
export type ListingAppeal = {
  decisionId: string;
  jobId: string;
  title: string;
  /** The first decision, its reason, and who made it: another operator decides the appeal where there is one. */
  decision: AppealableDecision;
  reason: string;
  decidedBy: string;
  decidedAt: Date;
  explanation: string;
  appealedBy: string;
  appealedAt: Date;
  /** What the rules find in the job as its listing would read now; empty when the owner has fixed it. */
  flags: ListingFlag[];
};

/** A moderation decision as the listing's own workspace reads it, with its appeal and outcome. Never who decided. */
export type OwnListingDecision = {
  decision: AppealableDecision;
  reason: string;
  decidedAt: Date;
  /** The last moment to appeal, and whether it has passed. */
  until: Date;
  passed: boolean;
  explanation: string | null;
  appealedAt: Date | null;
  outcome: AppealOutcome | null;
  outcomeReason: string | null;
};

/**
 * The owner's appeal of a moderation decision (AIV-P5-062), for members who may publish the job (`job.publish`). Both
 * throw `JobError('not_found')` for a job or decision the workspace does not have, and `ForbiddenError`.
 */
export interface ListingAppeals {
  get(ctx: WorkspaceContext, jobId: string, decisionId: string): Promise<OwnListingDecision>;
  /**
   * Sends the one appeal, validated by `appealSchema`; `moderation.appealed` is audited in both logs, last. Changes nothing on the candidate site.
   * Throws `already_appealed`, or `appeal_window` more than 30 days after the decision.
   */
  appeal(ctx: WorkspaceContext, input: { jobId: string; decisionId: string; explanation: string }): Promise<void>;
}

/**
 * The operator console's moderation of job listings (AIV-P5-026, #530), for `/ops` only: each call in the workspace's own
 * withWorkspace as the app role (ADR-012 point 6). Callers check the platformOperator policy first; `decideListing` is called
 * only from server/operator.ts (architecture rule `operator-only-writes`). The rules only fill the queue: nothing is
 * removed without a person's decision.
 */
export interface ListingModeration {
  /** The workspace's published, not paused listings a rule flags and no person has decided as they read now. */
  listFlagged(workspaceId: string): Promise<FlaggedListing[]>;
  /** Every listing `listFlagged` or `listAppeals` would list in any workspace, in one query, for the operator bell: no word of it. */
  flaggedEverywhere(): Promise<{ workspaceId: string; postedAt: Date }[]>;
  /**
   * An operator's decision, validated by `moderationDecisionSchema`: "No problem" (a payment-flagged listing may then be
   * offered to search engines), "Ask for a fix" (stays published) or "Remove" (unpublished as AIV-P1-015 does, never
   * deleted). Stored until the listing next changes; `alongside` (the owner's email) runs in the same transaction, then
   * `listing.moderated` is audited in the platform and workspace logs, last. `shown` is the flags the operator was shown:
   * `JobError('not_in_queue')` when the listing is no longer published, undecided and flagged exactly so.
   */
  decideListing(
    input: { operatorId: string; workspaceId: string; jobId: string; shown: ListingFlag[] } & ModerationDecisionInput,
    alongside?: (tx: Tx, decisionId: string) => Promise<void>,
  ): Promise<void>;
  /** The workspace's appeals no person has decided, oldest first (AIV-P5-062). */
  listAppeals(workspaceId: string): Promise<ListingAppeal[]>;
  /**
   * An operator's decision on an appeal, validated by `appealDecisionSchema`. "accepted" puts a removed listing back
   * where the job may still be listed, and clears it as "No problem" does; "kept" changes nothing. `alongside` (the
   * owner's email) is told whether the job is published now, then `moderation.appeal_decided` is audited in both logs,
   * last. Throws `JobError`: `appeal_own` when this operator made the first decision and is not the `onlyOperator`,
   * `not_in_queue` when it was decided already or the job no longer reads as `shown`.
   */
  decideAppeal(
    input: {
      operatorId: string;
      workspaceId: string;
      jobId: string;
      decisionId: string;
      onlyOperator: boolean;
      shown: ListingFlag[];
    } & AppealDecisionInput,
    alongside?: (tx: Tx, now: { published: boolean }) => Promise<void>,
  ): Promise<void>;
}

/**
 * A job's approved rubric version for the worker (AIV-P1-072, AIV-P1-031), in the consumer's workspace-scoped
 * transaction `tx`: the version id and its competencies in order, or null when none is approved (never a draft).
 * The ranked candidates page (AIV-P1-034) reads competency names with it too, only in the member's transaction and
 * only after assessment's `listRanking` authorised the job. Server-side only; never called with a workspace id from
 * client input.
 */
export type { ApprovedSkill } from '../domain/rubric-skills.ts';
export interface ApprovedRubricReads {
  approvedRubric(
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ): Promise<{
    id: string;
    skills?: import('../domain/rubric-skills.ts').ApprovedSkill[];
    competencies: (Pick<Competency, 'name' | 'evidenceExpected' | 'weightPercent' | 'levelNeeded' | 'type'> & {
      skillNames?: string[];
      id: string;
      /** The domain pack that seeded it (AIV-P1-064), or null; the first pass asks a QA job for automation code (AIV-P1-020). */
      packKey: string | null;
    })[];
  } | null>;
  /**
   * The guide of each competency of the job's approved rubric, by competency id (AIV-P1-557): level descriptions,
   * indicators and code anchors from the catalogue version it was seeded from; a competency with none is left out.
   * Guidance for the mapping prompt and the reviewer only: it never reaches a score.
   */
  rubricGuides(tx: Tx, workspaceId: string, jobId: string): Promise<Map<string, CompetencyGuide>>;
}

export { jobFactsSchema, minorPerMajor, SALARY_PERIODS } from '../domain/job-facts.ts';
export type { JobFacts, SalaryPeriod } from '../domain/job-facts.ts';
