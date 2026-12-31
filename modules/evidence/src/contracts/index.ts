export { groupOrigins } from '../domain/fingerprint.ts';
export { README_LIMIT } from '../domain/repository.ts';
export { legacyScanCredit, LEVEL_CAP, quotesComment } from '../domain/mapping.ts';
// The only public surface of @credalent/evidence (ADR-002).
import type { CodeReadingView, CreditedCode } from '../application/codeReading.ts';
import type { EventDefinition } from '@credalent/db/outbox';
import type { InWorkspace, WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
export type { CodeReadingView, CreditedCode };
export { CODE_READING_SPAN, type CodeFinding, type CodeReadingStatus } from '../domain/codeReading.ts';
import type {
  CandidateCv,
  CvParseView,
  CvStatusView,
  RequestCvParseInput,
  RereadLinks,
  RereadPlan,
} from '../application/cvParse.ts';
import type { ListedProfile, WorkLinkRead } from '../application/profileExpansion.ts';
import type { DocumentReadView, RequestDocumentReadInput } from '../application/documentRead.ts';
import type { LinkReadView, RequestLinkReadInput } from '../application/linkRead.ts';
import type {
  CitedExcerpt,
  EvidenceItemView,
  RecordEvidenceInput,
  RecordEvidenceResult,
  RecordInterviewSummaryInput,
} from '../application/evidence.ts';
import type { StructuredReference, ReferenceView } from '../domain/reference.ts';
export {
  ASKS_FOR,
  ASKS_FOR_KEYS,
  credentialSchema,
  ISSUER_CONFIRMED,
  QUOTE_MAX,
  REVIEW_RATINGS,
  workReviewSchema,
  type AsksFor,
  type CredentialInput,
  type ReviewRating,
} from '../domain/credentials.ts';
export { referenceSchema, REFERENCE_ANSWERS, REFERENCE_ORIGINS, REFERENCE_LEVELS } from '../domain/reference.ts';
export type { ReferenceClaim, StructuredReference, ReferenceView } from '../domain/reference.ts';
import type { Comparison } from '../domain/corroboration.ts';
import type { EvidenceMappingView } from '../application/mapping.ts';
import type { EvidenceSearchHit, EvidenceSearchInput } from '../application/search.ts';
import type {
  EvidenceRequestView,
  OpenRequestOf,
  OpenRequestStatus,
  QueueRequestEmail,
  RequestDraft,
  RequestSend,
  RequestStateView,
  SentRequest,
  UndeliveredRequest,
} from '../application/requests.ts';
import type { InvitationDraft } from '../application/invitationDraft.ts';
import type { portalUseCases } from '../application/portal.ts';
import type { AnsweredRequest, RequestAnswers } from '../application/portalSubmissions.ts';
import type { QuestionAnswers } from '../application/questions.ts';
import type { RequestQuestion } from '../domain/questions.ts';
import type { AskedSkill, RequestState } from '../domain/request.ts';
import type {
  AuthorshipCheckView,
  RepositoryReadView,
  RequestRepositoryReadInput,
  SkillGradeView,
} from '../application/repositoryRead.ts';
import type { CompetencyLink, SourceDescription } from '../domain/evidence.ts';
import type { DuplicateFlag, DuplicateResolution } from '../domain/fingerprint.ts';
import type { CvMentions, MustHaveTerms } from '../domain/mentions.ts';

export {
  EvidenceError,
  isCandidatesWord,
  isInterviewFinding,
  PERSONAL_DATA_FIELDS,
  PROVENANCES,
  REFERENCE_ROLES,
  SOURCE_KINDS,
  STRENGTHS,
} from '../domain/evidence.ts';
export type {
  CompetencyLink,
  EvidenceErrorCode,
  EvidenceItem,
  EvidenceSource,
  Provenance,
  ReferenceRole,
  SourceDescription,
  SourceKind,
  Strength,
} from '../domain/evidence.ts';
export type {
  CitedExcerpt,
  EvidenceItemView,
  RecordEvidenceInput,
  RecordEvidenceResult,
  RecordInterviewSummaryInput,
} from '../application/evidence.ts';
export { besideReferee, emailsIn, REFEREE, withoutEmails } from '../domain/cvContact.ts';
export type { CvMentions, MustHaveTerms } from '../domain/mentions.ts';
export type { Comparison, ComparisonOutcome } from '../domain/corroboration.ts';
export type { EvidenceSearchHit, EvidenceSearchInput } from '../application/search.ts';
export { DUPLICATE_RESOLUTIONS, NEAR_DUPLICATE_THRESHOLD } from '../domain/fingerprint.ts';
export type { DuplicateFlag, DuplicateResolution } from '../domain/fingerprint.ts';
export type {
  AuthorshipCheckView,
  RepositoryReadView,
  RequestRepositoryReadInput,
  SkillGradeView,
} from '../application/repositoryRead.ts';
export { COVERAGE_GAPS, GRADE_REASONS, SKILL_GRADES, SKILL_SIGNALS_VERSION } from '../domain/skill-signals/classify.ts';
export type { Citation, CoverageGap, GradeReason, SkillGrade } from '../domain/skill-signals/classify.ts';
export { parseRepositoryUrl } from '../domain/repository.ts';
export type {
  AuthorshipCheck,
  AuthorshipClass,
  AuthorshipOutcome,
  RepositoryReadStatus,
} from '../domain/repository.ts';
export type { InvitationDraft } from '../application/invitationDraft.ts';
export type {
  DraftedAsks,
  EvidenceRequest,
  EvidenceRequestView,
  OpenRequestOf,
  OpenRequestStatus,
  QueueRequestEmail,
  RequestDraft,
  RequestOutcome,
  RequestSend,
  RequestStateView,
  SentRequest,
  UndeliveredRequest,
} from '../application/requests.ts';
export type {
  CandidateCv,
  CvParseView,
  CvStatusView,
  RequestCvParseInput,
  RereadLinks,
  RereadPlan,
} from '../application/cvParse.ts';
export type { ListedProfile, ListedProfileClaim, WorkLinkRead } from '../application/profileExpansion.ts';
export { CV_PARSE_STATUSES, NOTE_REASONS } from '../domain/cv.ts';
export type { DocumentReadView, RequestDocumentReadInput } from '../application/documentRead.ts';
export { DOCUMENT_READ_STATUSES } from '../domain/document.ts';
export type { DocumentReadStatus } from '../domain/document.ts';
export type { LinkReadView, RequestLinkReadInput } from '../application/linkRead.ts';
export { LINK_LABEL, LINK_READ_STATUSES } from '../domain/link.ts';
export type { LinkReadStatus } from '../domain/link.ts';
export type { CvParseStatus, NoteReason } from '../domain/cv.ts';
export {
  claimGroups,
  inAskOrder,
  DEFAULT_FOLLOW_UP,
  followUpPolicy,
  NOTE_MAX,
  openClaims,
  portalPath,
  REISSUABLE,
  REQUEST_STATUSES,
  type FollowUpPolicy,
} from '../domain/request.ts';
export type { EvidenceGapRow, EvidenceMappingView, MappingRun } from '../application/mapping.ts';
export { CLAIM_LIMIT } from '../domain/mapping.ts';
export { CV_ROLE_LIMIT, CV_SKILL_LIMIT } from '../domain/cv.ts';
export { FIXED_LIMITS } from '../domain/fixedLimits.ts';
export type { EvidenceGap, GapKind, StoredChange } from '../domain/mapping.ts';
export type {
  ClaimGroup,
  DeliveryFailure,
  ListedProfileItem,
  OpenClaim,
  SkillAsk,
  AskedSkill,
  PortalAnswer,
  RequestChannel,
  RequestState,
  RequestStatus,
} from '../domain/request.ts';
export type { MyRequest, PortalKey, PortalScope, PortalView, SaveOutcome } from '../application/portal.ts';
export type { AnsweredRequest, RequestAnswers } from '../application/portalSubmissions.ts';
export type { QuestionAnswers } from '../application/questions.ts';
export {
  AI_POLICIES,
  ANSWER_MAX,
  DISCLOSURE_MAX,
  FACT_ASKS,
  factAsksSchema,
  FILE_TYPES,
  HELP_MAX,
  hasAnswer,
  LABEL_MAX,
  MAX_QUESTIONS,
  OPTION_MAX,
  OPTIONS_MAX,
  QUESTION_TYPES,
  questionAnswerSchema,
  questionSchema,
  questionsSchema,
  requiredAnswered,
  WORDING_MAX,
  WORK_MINUTES,
  WORK_TASK_MAX,
  WORK_TITLE_MAX,
} from '../domain/questions.ts';
export type { AiPolicy, FactAsk, QuestionAnswer, QuestionType, RequestQuestion } from '../domain/questions.ts';
/** The candidate upload portal (AIV-P1-041), built by `createEvidencePortal` in the composition. */
export type EvidencePortal = ReturnType<typeof portalUseCases>;

const requestEvent = <T extends string>(type: T) =>
  ({
    type,
    payload: z.strictObject({ requestId: z.uuid(), candidateId: z.uuid(), jobId: z.uuid() }),
  }) satisfies EventDefinition<{ requestId: string; candidateId: string; jobId: string }>;

/**
 * An evidence request's life after a person sent it (AIV-P1-037), written to `evidence.outbox` with the change: the
 * ticket's `evidence_request.sent`, `.opened`, `.answered` and `.quiet`. Strict, opaque ids only (AGENTS.md 1.2, 3.1).
 */
export const EvidenceRequestSentV1 = requestEvent('EvidenceRequestSent.v1');
export const EvidenceRequestOpenedV1 = requestEvent('EvidenceRequestOpened.v1');
export const EvidenceRequestAnsweredV1 = requestEvent('EvidenceRequestAnswered.v1');
export const EvidenceRequestQuietV1 = requestEvent('EvidenceRequestQuiet.v1');

/**
 * One automatic follow-up slot of a sent request falling due (AIV-P1-040): scheduled on the evidence queue by its
 * consumer, never written to the outbox. Slot 1 is two days (the policy) after the send; see `followUpStep`.
 */
export const EvidenceRequestFollowUpDueV1 = {
  type: 'EvidenceRequestFollowUpDue.v1',
  payload: z.strictObject({ requestId: z.uuid(), slot: z.int().min(1).max(3) }),
} satisfies EventDefinition<{ requestId: string; slot: number }>;

/**
 * The ticket's "evidence.recorded": written to `evidence.outbox` in the transaction that records a source and its
 * items, and sent to the `assessment` queue so the candidate is assessed again (AIV-P1-031). Strict and opaque ids only
 * (AGENTS.md 1.2, 3.1); the envelope carries the workspace id and the time. `classifierVersion` is set on a repository
 * re-read for a newer skill classifier (AIV-P1-182) and carried through mapping, so the score change says why.
 */
export const EvidenceRecordedV1 = {
  type: 'EvidenceRecorded.v1',
  payload: z.strictObject({
    candidateId: z.uuid(),
    sourceId: z.uuid(),
    itemIds: z.array(z.uuid()),
    githubProven: z.literal(true).optional(),
    classifierVersion: z.int().positive().optional(),
  }),
} satisfies EventDefinition<{
  candidateId: string;
  sourceId: string;
  itemIds: string[];
  githubProven?: true | undefined;
  classifierVersion?: number | undefined;
}>;

/**
 * Written to `evidence.outbox` with a pending repository source and sent to the `evidence` queue, whose worker job
 * `evidence.repository.read` reads the repository (AIV-P1-026). Strict, opaque ids only: the link, login and emails
 * stay in `evidence.repository_read`.
 */
export const RepositoryReadRequestedV1 = {
  type: 'RepositoryReadRequested.v1',
  payload: z.strictObject({ candidateId: z.uuid(), sourceId: z.uuid(), githubProven: z.literal(true).optional() }),
} satisfies EventDefinition<{ candidateId: string; sourceId: string; githubProven?: true | undefined }>;

/**
 * `evidence.github.profile-expand` queues a read for the best public repositories of a GitHub profile a CV links
 * (AIV-P1-112). Strict, opaque ids only: the login stays in `evidence.profile_expansion`.
 */
export const GitHubProfileExpandRequestedV1 = {
  type: 'GitHubProfileExpandRequested.v1',
  payload: z.strictObject({ candidateId: z.uuid(), expansionId: z.uuid() }),
} satisfies EventDefinition<{ candidateId: string; expansionId: string }>;

/**
 * Written to `evidence.outbox` and sent to the `evidence` queue, whose worker job `evidence.repository.refresh-stale`
 * re-reads the candidate's stale repository sources and grades their skill signals against the job's approved rubric
 * version (AIV-P1-072). The pack page (AIV-P2-011, #125) asks for it before a hiring owner decides. Strict, opaque ids only.
 */
export const RepositoryRefreshRequestedV1 = {
  type: 'RepositoryRefreshRequested.v1',
  payload: z.strictObject({ candidateId: z.uuid(), jobId: z.uuid() }),
} satisfies EventDefinition<{ candidateId: string; jobId: string }>;

/**
 * Written to `evidence.outbox` and sent to the `evidence` queue, whose worker job `evidence.code-reading` reads the
 * candidate's own files for a job that asks for it (AIV-P1-194). Opaque ids only.
 */
export const EvidenceCodeReadingRequestedV1 = {
  type: 'EvidenceCodeReadingRequested.v1',
  payload: z.strictObject({ candidateId: z.uuid(), jobId: z.uuid() }),
} satisfies EventDefinition<{ candidateId: string; jobId: string }>;

/**
 * Written to `evidence.outbox` and sent to the `evidence` queue, whose worker job `evidence.mapping` maps the
 * candidate's evidence to the job's approved rubric version (AIV-P1-027). One per candidate and job, fanned out from
 * `EvidenceRecorded.v1` (each open job the candidate applied to), `RubricApproved.v1` and `JobReopened.v1` (each
 * applicant), or asked for one person (a release, a re-assess, a match run). Opaque ids only;
 * `classifierVersion` as on the `EvidenceRecorded.v1` it came from.
 */
export const EvidenceMappingRequestedV1 = {
  type: 'EvidenceMappingRequested.v1',
  payload: z.strictObject({
    candidateId: z.uuid(),
    jobId: z.uuid(),
    githubProven: z.literal(true).optional(),
    classifierVersion: z.int().positive().optional(),
    /** A match run is waiting for this one (AIV-P2-021): answered even when it fails. */
    match: z.literal(true).optional(),
  }),
} satisfies EventDefinition<{
  candidateId: string;
  jobId: string;
  githubProven?: true | undefined;
  classifierVersion?: number | undefined;
  match?: true | undefined;
}>;

/**
 * A mapping a match run asked for that will not come (AIV-P2-021): written to `evidence.outbox`, sent to the
 * `assessment` queue. `budget`: today's AI budget is used up, so it is not retried. Opaque ids only.
 */
export const EvidenceMappingFailedV1 = {
  type: 'EvidenceMappingFailed.v1',
  payload: z.strictObject({
    candidateId: z.uuid(),
    jobId: z.uuid(),
    reason: z.enum(['budget', 'failed']),
    evidenceSignature: z.string().optional(),
  }),
} satisfies EventDefinition<{
  candidateId: string;
  jobId: string;
  reason: 'budget' | 'failed';
  evidenceSignature?: string | undefined;
}>;

/**
 * The ticket's "evidence.mapped": written to `evidence.outbox` with a stored mapping run and sent to the `assessment`
 * queue, whose consumer scores the candidate again (AIV-P1-031). Opaque ids only; `classifierVersion` as on the
 * `EvidenceMappingRequested.v1` it came from, so the score change is audited as a re-read (AIV-P1-182);
 * `unmatchedAuthorship` when the run no longer counts links the newest run stored from a repository with no commit
 * matched to the candidate, so the score change is audited with that reason (AIV-P1-459);
 * `heldReadings` likewise when it held a stored code reading to its findings (AIV-P1-796). `applicationId` is the
 * candidate's application to this job (AIV-P5-045), absent for someone who has none (a match run's candidate).
 * `firstCheck`, with it: whether this is the first run stored for them since they applied; false for a re-run.
 */
export const EvidenceMappedV1 = {
  type: 'EvidenceMapped.v1',
  payload: z.strictObject({
    candidateId: z.uuid(),
    jobId: z.uuid(),
    rubricVersionId: z.uuid(),
    mappingId: z.uuid(),
    applicationId: z.uuid().optional(),
    firstCheck: z.boolean().optional(),
    githubProven: z.literal(true).optional(),
    classifierVersion: z.int().positive().optional(),
    unmatchedAuthorship: z.literal(true).optional(),
    narrowedReferences: z.literal(true).optional(),
    heldReadings: z.literal(true).optional(),
    /** For a match run (AIV-P2-021): the evidence signature as the mapping began, so later items make them due. */
    evidenceSignature: z.string().optional(),
  }),
} satisfies EventDefinition<{
  evidenceSignature?: string | undefined;
  candidateId: string;
  jobId: string;
  rubricVersionId: string;
  mappingId: string;
  applicationId?: string | undefined;
  firstCheck?: boolean | undefined;
  githubProven?: true | undefined;
  classifierVersion?: number | undefined;
  unmatchedAuthorship?: true | undefined;
  narrowedReferences?: true | undefined;
  heldReadings?: true | undefined;
}>;

/**
 * Written to `evidence.outbox` in the transaction in which a person resolves a contradiction, and sent to the
 * `assessment` queue, whose consumer scores that candidate for that job again (AIV-P1-098). `rubricVersionId` is the
 * version the comparison's mapping run was made against. Opaque ids only: no note, limit, excerpt or name.
 */
export const ContradictionResolvedV1 = {
  type: 'ContradictionResolved.v1',
  payload: z.strictObject({
    candidateId: z.uuid(),
    jobId: z.uuid(),
    rubricVersionId: z.uuid(),
    comparisonId: z.uuid(),
  }),
} satisfies EventDefinition<{ candidateId: string; jobId: string; rubricVersionId: string; comparisonId: string }>;

/**
 * Written to `evidence.outbox` with a pending `cv` source and sent to the `evidence` queue, whose worker job
 * `evidence.cv.parse` parses the CV once its file is clean (AIV-P1-025). Strict, opaque ids only.
 */
export const CvParseRequestedV1 = {
  type: 'CvParseRequested.v1',
  payload: z.strictObject({ candidateId: z.uuid(), sourceId: z.uuid() }),
} satisfies EventDefinition<{ candidateId: string; sourceId: string }>;

/**
 * Written to `evidence.outbox` with a pending `document` source and sent to the `evidence` queue, whose worker job
 * `evidence.document.read` reads the document once its file is clean (AIV-P1-028). Strict, opaque ids only.
 */
export const DocumentReadRequestedV1 = {
  type: 'DocumentReadRequested.v1',
  payload: z.strictObject({ candidateId: z.uuid(), sourceId: z.uuid() }),
} satisfies EventDefinition<{ candidateId: string; sourceId: string }>;

/**
 * Written to `evidence.outbox` with a pending `shipped_product` source and sent to the `evidence` queue, whose worker
 * job `evidence.link.read` fetches the link behind the SSRF guard (AIV-P1-077). Strict, opaque ids only: the link
 * stays in `evidence.link_read`.
 */
export const LinkReadRequestedV1 = {
  type: 'LinkReadRequested.v1',
  payload: z.strictObject({ candidateId: z.uuid(), sourceId: z.uuid() }),
} satisfies EventDefinition<{ candidateId: string; sourceId: string }>;

/**
 * Every call takes the request context from `WorkspacesContract.withWorkspace` and runs in its scoped transaction,
 * so the workspace id never comes from client input (ADR-005). Role checks go through the workspaces `authorize`;
 * refusals throw `ForbiddenError`, rule failures `EvidenceError`.
 */
export type GitHubProof = { accountId: number; login: string; provenAt: Date; requestId: string };

export interface EvidenceContract {
  getGitHubProofs(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<GitHubProof[]>;
  /**
   * Stores one source and the items it backs, with their competency links, and writes `EvidenceRecorded.v1` in the
   * same transaction. Admins and recruiters. Throws `EvidenceError` (`claim_strength` "A claim cannot be stronger than
   * Supporting", `limit` "State what this evidence does not show", `provenance`, `strength`, …) and writes nothing.
   */
  recordEvidence(ctx: WorkspaceContext, input: RecordEvidenceInput): Promise<RecordEvidenceResult>;
  /**
   * Stores a recruiter's reference call notes as a `reference_call` source ("Reference call, 11 Nov") with one
   * Supporting, Candidate-submitted item; who was called is kept by role only (`REFERENCE_ROLES`), never a name. The
   * notes are fingerprinted, so notes copied from the candidate's write-up are one origin with it. Admins and recruiters;
   * anyone else gets `ForbiddenError` and nothing is stored. Throws `EvidenceError` (`reference_role`, `called_on`,
   * `excerpt`) and writes nothing.
   */
  recordReferenceCall(ctx: WorkspaceContext, input: StructuredReference): Promise<RecordEvidenceResult>;
  listReferences(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<ReferenceView[]>;
  /**
   * Stores what a person confirmed from an interviewer's meeting summary (AIV-P1-115) as an `interview_note` source
   * ("Interviewer's summary, 24 Nov") with one item per changed competency, each citing its excerpt and linked to that
   * competency of the job: Medium and "Candidate-submitted" provenance for a strengthening, Claim only for a
   * weakening, never Strong and never "Independently corroborated", with the limit "The interviewer's summary of the
   * interview: their word, not inspected work." With `from: 'scorecard'` it stores a submitted scorecard's notes
   * (AIV-P2-006) the same way: "Interviewer's scorecard, 26 Nov", one item per rated competency citing its note, with
   * the limit "One interviewer saw this in the interview. Not checked by a second source." (AIV-P1-472), or for a Not
   * shown, the interviewer's finding (AIV-P1-473), "The interviewer's finding: not shown in the interview. It adds
   * nothing to what is backed by evidence." Writes `EvidenceRecorded.v1`. Anyone who may submit a scorecard on the
   * job (`scorecard.submit`: a hiring owner or interviewer needs a grant on it); `ForbiddenError` otherwise, storing
   * nothing. Throws `EvidenceError` (`strength`, `excerpt`, `level`).
   */
  recordInterviewSummary(ctx: WorkspaceContext, input: RecordInterviewSummaryInput): Promise<RecordEvidenceResult>;
  /**
   * The comparisons of the candidate's newest mapping run for the job (AIV-P1-029), oldest first: contradictions (open
   * while `resolvedAt` is null) and agreement facts, each citing both items by id. An open contradiction shows both
   * items as "Contradictory" in `listEvidenceForCandidate`, so the score leaves them out. Every role with a grant on
   * the job.
   */
  listComparisons(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<Comparison[]>;
  /**
   * A person resolves a contradiction (AIV-P2-063): which of the two items stands (`standingItemId`, or null when both
   * do), a note on why, and the limit the items then state. A standing item shows its own provenance again; the other
   * stays "Contradictory" and counts nowhere. A re-map keeps the resolution while the same two excerpts contradict.
   * Audited (`evidence.contradiction_resolved`: actor, time, note, the standing item) as the last statement; changes no
   * stage, rank or contact. Admins and recruiters. Throws `EvidenceError` (`resolution_note`, `limit`, `standing`,
   * `comparison_not_found`).
   */
  resolveContradiction(
    ctx: WorkspaceContext,
    comparisonId: string,
    input: { note: string; limit: string; standingItemId: string | null },
  ): Promise<void>;
  /**
   * Links an item to a competency of a job's rubric; linking twice keeps one link, at the latest level. A changed level
   * is audited (`evidence.level_changed`: actor, time, `reason`, the old and new level) as the last statement
   * (AIV-P2-063). Admins and recruiters. Throws `EvidenceError` (`level`, `level_reason`, `not_found`).
   */
  linkToCompetency(ctx: WorkspaceContext, itemId: string, link: CompetencyLink, reason: string): Promise<void>;
  /**
   * The candidate's items, oldest first, each with its source and its links to `jobId`'s competencies; items of an
   * earlier mapping run for the job are left out (AIV-P1-027). An empty list when there are none. Admins and recruiters.
   */
  listEvidenceForCandidate(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<EvidenceItemView[]>;
  /**
   * Which of each job's `mustHaves` each candidate's CV mentions (AIV-P2-159), by job then candidate: computed from the
   * stored CV items, and from the CV's text while it is only `read` (AIV-P2-251); never stored, no model call, nothing queued. A mention is a claim. Admins and recruiters only:
   * `ForbiddenError` for a job-scoped role.
   */
  listCvMentionsForJobs(
    ctx: WorkspaceContext,
    of: ReadonlyMap<string, { candidateIds: readonly string[]; mustHaves: readonly MustHaveTerms[] }>,
  ): Promise<Map<string, Map<string, CvMentions>>>;
  /**
   * Of `people` (each with the ids of their records), those whose CV lists skills while no term of `competencies`
   * matches any of their stored excerpts (AIV-P2-155). No model call, nothing stored. Admins and recruiters only.
   */
  listNoRelatedSkills(
    ctx: WorkspaceContext,
    people: ReadonlyMap<string, readonly string[]>,
    competencies: readonly MustHaveTerms[],
  ): Promise<Set<string>>;
  /**
   * The top-bar search's Evidence group (AIV-P1-162, AIV-P1-794): at most five items, newest first, whose source label
   * and excerpt hold every word of the query, from this workspace only, each with its own excerpt, source label,
   * provenance and the item its job's profile shows for it (`anchorItemId`). A hit is kept only for a candidate of
   * `applications` who is named, once `candidate.view` on that application's job is authorised. Admins and recruiters
   * find recorded items. A hiring owner or interviewer finds only items linked to that job, from its newest mapping run,
   * each line once per provenance, never a raw page or another job's evidence. Stop words and the names of the
   * workspace's people are not searched. No model is called. Reads only: it changes no score, rank or stage.
   */
  searchEvidence(ctx: WorkspaceContext, input: EvidenceSearchInput): Promise<EvidenceSearchHit[]>;
  /**
   * The quotes of one job's ranking (AIV-P1-518), in one read: for each of `refs` (the item each row's reason cites),
   * its excerpt and source. Left out: another workspace's item, one not linked to this job, one under an open
   * contradiction, and the candidate's own word (a claim is never quoted). Every role with a grant on the job;
   * `ForbiddenError` otherwise. Reads only, and logs nothing: an excerpt is candidate data.
   */
  citedExcerpts(
    ctx: WorkspaceContext,
    jobId: string,
    refs: readonly { itemId: string; candidateId: string }[],
  ): Promise<CitedExcerpt[]>;
  /**
   * The candidate's source ids grouped into origins, oldest first (AIV-P1-071): near-duplicate sources (by text
   * fingerprint, similarity at least `NEAR_DUPLICATE_THRESHOLD`) form one origin, so one write-up never counts as two
   * independent origins (AIV-P1-029). A source with no fingerprint is its own origin. Admins and recruiters.
   */
  listOriginGroups(ctx: WorkspaceContext, candidateId: string): Promise<string[][]>;
  /**
   * "Also submitted by another applicant" flags on either side of which the candidate stands, oldest first: raised by
   * `recordEvidence` when another candidate's source in this workspace is a near-duplicate, never across workspaces.
   * Each cites both sources by opaque id. A flag changes no score, rank, stage or contact. Admins and recruiters.
   */
  listDuplicateFlags(ctx: WorkspaceContext, candidateId: string): Promise<DuplicateFlag[]>;
  /**
   * Names the workspace's sources among `sourceIds` (AIV-P1-133): id, candidate id, kind, label and captured date, never
   * an excerpt, file id or address, so a flag can cite the other applicant's source. Another workspace's or an unknown id
   * is absent from the result. Admins and recruiters.
   */
  describeSources(ctx: WorkspaceContext, sourceIds: readonly string[]): Promise<SourceDescription[]>;
  /**
   * A person resolves a flag with a reason; resolving again replaces the reason. Audited (`evidence.flag_resolved`:
   * actor, time, reason) as the last statement. Admins and recruiters. Throws `EvidenceError` (`resolution`,
   * `flag_not_found`).
   */
  resolveDuplicateFlag(ctx: WorkspaceContext, flagId: string, resolution: DuplicateResolution): Promise<void>;
  /**
   * Deletes all the workspace's evidence, for the demo seed's reset (AIV-P0-031); the workspaces purge follows in the
   * same `ctx.tx` and its `workspace.purged` audit entry covers these deletes too. Admins. Throws
   * `EvidenceError('not_synthetic')`, deleting nothing, unless the workspace and all its evidence is synthetic.
   */
  purgeSyntheticEvidence(ctx: WorkspaceContext): Promise<void>;
  /**
   * Stores a pending `repository` source for a public https://github.com/<owner>/<repository> link and queues its read
   * (`RepositoryReadRequested.v1`), once per candidate and normalised URL (lower case, no `.git`, trailing slash, query
   * or fragment): a second request returns the first read's `sourceId` and queues nothing. Commits count as the
   * candidate's only when they match `githubLogin` (null when they supplied none: emails only, strength cap Medium),
   * one of `emails` or a Co-authored-by trailer naming them. Admins and recruiters. Throws `EvidenceError`
   * (`repository_url`, `github_login`) and writes nothing.
   */
  requestRepositoryRead(ctx: WorkspaceContext, input: RequestRepositoryReadInput): Promise<{ sourceId: string }>;
  /**
   * The read's status and measured numbers, with the authorship share evidence mapping caps strength by (generated-only
   * commits left out); `share` and `strengthCap` are null unless read, and `strengthCap` also when no commit was matched
   * to the candidate (`unmatched`: it backs nothing, AIV-P1-459). Null when the workspace has no such read.
   * Admins and recruiters.
   */
  getRepositoryRead(ctx: WorkspaceContext, sourceId: string): Promise<RepositoryReadView | null>;
  /**
   * The repository reads of the job's candidates among `candidateIds`, each with its authorship outcome (AIV-P1-106):
   * one of `AuthorshipOutcome`, from the stored status and commit numbers only. A fork or an inaccessible repository
   * carries no numbers and so counts nothing. A candidate with no application on the job is left out; a hiring owner or
   * interviewer needs a grant on the job (`candidate.view`: `ForbiddenError` otherwise, returning nothing). Reads only:
   * it changes no score, stage, rank or visibility.
   */
  listCodeReadings(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<CodeReadingView[]>;
  /**
   * The lines of the candidate's own files their evidence for the job cites (AIV-P2-103), from the stored readings: only
   * repositories the authorship check credits to them, and only excerpts that still hold every line of their range.
   * `candidate.view` on the job, as `listCodeReadings`.
   */
  listCreditedCode(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<CreditedCode[]>;
  listAuthorshipChecks(
    ctx: WorkspaceContext,
    jobId: string,
    candidateIds: readonly string[],
  ): Promise<AuthorshipCheckView[]>;
  /**
   * Stores a pending `cv` source (label "CV") for an uploaded CV file and queues its parse (`CvParseRequested.v1`). The
   * worker parses it only once the files module has settled the file clean (FileClean.v1); every statement becomes a
   * claim ("Claim awaiting validation", Claim only) citing "CV, page N", and the CV's emails and phones go to the
   * candidate record only. Admins and recruiters.
   */
  requestCvParse(ctx: WorkspaceContext, input: RequestCvParseInput): Promise<{ sourceId: string }>;
  /**
   * The parse's status (`pending` "Reading the CV", `unreadable` "This CV could not be read.", `waiting` "Waiting for tomorrow's AI allowance", `failed` "Parsing failed,
   * retry", `read` a held person's CV, kept for the model until they are picked, `needs_name` picked with no name to hide, `parsed`) and the CV's "Unusual content in this source" notes, each quoting the CV with "page N", for the
   * Candidate screen (AIV-P1-045). Null when the workspace has no such parse. Admins and recruiters.
   */
  getCvParse(ctx: WorkspaceContext, sourceId: string): Promise<CvParseView | null>;
  /**
   * Reads a CV that could not be read again (AIV-P1-134): a `failed` parse goes back to pending ("Reading the CV…") and
   * `CvParseRequested.v1` is written for the same source (opaque ids), never a new source. Admins and recruiters.
   * Audited (`evidence.retried`). Throws `EvidenceError('cv_not_found')` for no such CV in the workspace, and
   * `EvidenceError('not_retryable')` unless the parse is `failed` (so a second retry while it is pending writes nothing).
   * `jobId` is the job it is asked from: `EvidenceError('not_found')` for one the candidate never applied to,
   * `JobClosedError` for a closed one (AIV-P1-725).
   */
  retryCvParse(ctx: WorkspaceContext, sourceId: string, jobId: string): Promise<void>;
  /**
   * What "Re-read CV and links" would queue (AIV-P1-703), for its preview: counts of the links the CV lists that are not
   * read, pending or kept already. Run the answer after the transaction ends: it reads the file. Null when they cannot be
   * counted here (a scan, a failed read), `nothing_new` when today's reader has read them already. Access and errors as
   * `rereadCv`. Writes nothing.
   */
  planReread(
    ctx: WorkspaceContext,
    target: { candidateId: string; jobId: string; sourceId?: string | undefined },
  ): Promise<() => Promise<RereadPlan>>;
  /**
   * "Re-read CV and links" (AIV-P1-703): the named CV, or the candidate's newest, goes back to pending and
   * `CvParseRequested.v1` is written for the same source; the worker reads the file again and queues its repository,
   * profile and work links once each (a held person's are kept, and their claims refreshed), without a new score. A CV
   * not read yet, or that could not be read, gets its first full parse. Admins and recruiters, on the candidate's job.
   * Audited (`cv.reread`) with `planned`, the server's own `planReread` counts. Null, with nothing written, when
   * today's reader has read its links already. `EvidenceError('not_found')` for a job they never applied to,
   * `cv_not_found` for no such CV of theirs, `not_retryable` while it is being read or after the content filter refused
   * it; `JobClosedError` for a closed job (AIV-P1-725).
   */
  rereadCv(
    ctx: WorkspaceContext,
    target: { candidateId: string; jobId: string; sourceId?: string | undefined },
    planned?: RereadLinks | null,
  ): Promise<{ askedAt: Date } | null>;
  /**
   * Assesses a candidate's evidence for the job again after its mapping failed for good (AIV-P1-165): queues
   * `EvidenceMappingRequested.v1` for that candidate and job only. Admins and recruiters. Audited (`evidence.retried`).
   * Throws `EvidenceError('not_retryable')` when no failure is recorded (so a second retry writes nothing), `not_found`
   * for a job they have no application on, and `JobClosedError` for a closed job (AIV-P1-725).
   */
  retryMapping(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<void>;
  /**
   * Assesses a candidate's evidence for the job again on a person's request, scored or not: queues
   * `EvidenceMappingRequested.v1` for that candidate and job only (a recorded failure ends too). Admins and recruiters,
   * on the candidate's job; `EvidenceError('not_found')` for a job they never applied to, `JobClosedError` for a closed
   * one (AIV-P1-725). Audited
   * (`evidence.retried`). Nothing is rejected, advanced or contacted.
   */
  reassess(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<void>;
  /**
   * "Run first pass on N" from the Inbox (AIV-P1-333): `reassess` for each candidate and job, which makes the first
   * pass once the mapping re-scores. Every person is checked as `reassess` checks one (admins and recruiters, on a job
   * the candidate applied to) before anything is written, so one refusal (`ForbiddenError`,
   * `EvidenceError('not_found')`) queues nothing for anyone. A closed job is refused (`JobClosedError`, AIV-P1-478), also
   * before anything is written. A person whose mapping the content filter refused is left
   * out (a person reads that CV), with nothing queued or audited. Each queued one is audited (`evidence.retried`,
   * reason `first-pass`), last. Nothing is rejected, advanced or contacted.
   */
  runFirstPass(ctx: WorkspaceContext, targets: readonly { candidateId: string; jobId: string }[]): Promise<void>;
  /**
   * Each candidate's newest CV parse status and whether mapping their evidence to the job failed for good
   * (AIV-P1-165), in `candidateIds` order: what the ranking and the profile say while a CV is read and assessed. Every
   * role with a grant on the job; a job-scoped member is refused unless every candidate applied to a job they may see.
   */
  listCvStatuses(ctx: WorkspaceContext, jobId: string, candidateIds: string[]): Promise<CvStatusView[]>;
  /**
   * Every CV stored for the candidate, newest first (AIV-P1-707): the profile's CV card offers "Download CV" for each.
   * `file.download`: admins and recruiters; a job-scoped role is refused (`ForbiddenError`, AGENTS.md 1.9). Writes nothing.
   */
  listCandidateCvs(ctx: WorkspaceContext, candidateId: string): Promise<CandidateCv[]>;
  /**
   * `listCvStatuses` for the candidates given of each job, by job id, in one read (AIV-P1-574). Admins and recruiters
   * only: `ForbiddenError` for a job-scoped role.
   */
  listCvStatusesForJobs(
    ctx: WorkspaceContext,
    candidatesOf: ReadonlyMap<string, readonly string[]>,
  ): Promise<Map<string, CvStatusView[]>>;
  /**
   * How many repository, document and link reads are still pending for these candidates of the job (AIV-P1-246): a
   * count only, with `listCvStatuses`' access. Writes nothing.
   */
  countPendingReads(ctx: WorkspaceContext, jobId: string, candidateIds: string[]): Promise<number>;
  /**
   * Stores a pending `document` source (the given label, provenance "Candidate-submitted") for an uploaded document,
   * write-up or image and queues its read (`DocumentReadRequested.v1`). The worker reads it only once the files module
   * has settled the file clean (FileClean.v1; FileRejected.v1 marks it unreadable): one item per page, "Candidate-
   * submitted", at most Medium, cited "<label>, page N", with the limit "<label> supplied, authorship unverified."; its
   * text is fingerprinted once. Admins and recruiters. Throws `EvidenceError('source_label')`.
   */
  requestDocumentRead(ctx: WorkspaceContext, input: RequestDocumentReadInput): Promise<{ sourceId: string }>;
  /**
   * The read's status (`pending`, `read`, `unreadable`, `failed`) and the document's "Unusual content in this source"
   * notes, each quoting the document with "page N" (`hidden_text` when the file hides it). Null when the workspace has
   * no such read. Admins and recruiters.
   */
  getDocumentRead(ctx: WorkspaceContext, sourceId: string): Promise<DocumentReadView | null>;
  /**
   * Stores a pending `shipped_product` source (the given label, provenance "Candidate-submitted") for a shipped-product
   * page, published write-up, case study or design share link, and queues its read (`LinkReadRequested.v1`), once per
   * candidate and link as supplied: a second request returns the first `sourceId`. The worker fetches it behind the
   * SSRF guard (https only, no credentials, public addresses only and pinned, at most 3 redirects, 10 s, 2 MB of HTML,
   * robots.txt respected) and stores the page title and one item with the page text, "Candidate-submitted", at most
   * Medium, cited by the label, with the limit "<label> supplied, authorship unverified."; its text is fingerprinted
   * once. A link that cannot be fetched is `not_reachable` and nothing is scored from it.
   * Admins and recruiters. Throws `EvidenceError('source_label')`.
   */
  requestLinkRead(ctx: WorkspaceContext, input: RequestLinkReadInput): Promise<{ sourceId: string }>;
  /**
   * The read's status (`pending`, `read`, `not_reachable` "We could not open this link" beside `url`, `failed`), the
   * label every note is cited by, the page title, and the page's "Unusual content in this source" notes. Null when the
   * workspace has no such read. Admins and recruiters.
   */
  getLinkRead(ctx: WorkspaceContext, sourceId: string): Promise<LinkReadView | null>;
  /**
   * The drafts of one confirmed preview (AIV-P2-119, AIV-P1-564): a request per candidate naming exactly these
   * competencies and required skills, audited last; a skill already asked is never asked again. Skipped: held, an open
   * request, nothing left to ask. Sends nothing. Admins and recruiters.
   */
  createDraftRequests(
    ctx: WorkspaceContext,
    jobId: string,
    targets: readonly { candidateId: string; competencyIds: readonly string[]; skillIds: readonly string[] }[],
  ): Promise<{
    drafted: string[];
    skipped: { candidateId: string; reason: 'not_assessed' | 'open_request' | 'nothing_to_request' }[];
  }>;
  /** The skills already asked of these candidates for the job (AIV-P1-564). `candidate.view` on the job. */
  listSkillAsks(ctx: WorkspaceContext, jobId: string, candidateIds: readonly string[]): Promise<AskedSkill[]>;
  /**
   * The competencies the candidate said they cannot share evidence for on this job (AIV-P1-783), by their latest answer on
   * each. It changes no score. Every role granted the job (`candidate.view`).
   */
  listDeclined(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<string[]>;
  /**
   * A draft evidence request naming the candidate's open claims for the job (items resting on "Claim awaiting
   * validation" or "To check in interview") or, with none, a competency ask for each competency of the approved rubric
   * nothing on file speaks to (AIV-P1-466); and, when the CV lists a GitHub profile Credalent could not read, one
   * listed-profile item (AIV-P1-210), with the default follow-up policy (after 2 days, at most twice). With
   * `competencyId` (AIV-P1-455) it asks for that competency unless a claim already does, joining the open draft
   * (audited `evidence_request.edited`) or returning a sent request unchanged. Audited. Admins and recruiters. Throws
   * `EvidenceError` (`link_not_requestable`, `not_on_rubric`, `nothing_to_request` "Nothing rests on a claim for this job", `open_request`,
   * `not_assessed` for someone held, AIV-P2-160) and creates nothing. With `questionsOnly` (AIV-P2-163) it returns the
   * open request or makes an empty draft for the recruiter's own questions and the "Practical facts" block, also for
   * someone held, since nothing in it scores.
   */
  createDraftRequest(
    ctx: WorkspaceContext,
    input: {
      candidateId: string;
      jobId: string;
      competencyId?: string;
      linkSourceId?: string;
      /** `platform:key` or `workspace:key`, a required skill of the approved rubric (AIV-P1-564). */
      skillId?: string;
      questionsOnly?: true;
    },
  ): Promise<EvidenceRequestView>;
  /**
   * A person sends a draft with the message they confirmed (stored as sent) and their follow-up choice (`true`: the
   * workspace's policy at the send, `followUpPolicy` of its settings, AIV-P1-107; `false`: no follow-up): status
   * "sent", a portal token issued (stored only as its SHA-256, valid 30 days; its link is `portalPath`),
   * `EvidenceRequestSent.v1` written, and `queueEmail` called with the sent request and the token to queue the candidate's email in `ctx.tx` (the notifications module's `queueEmail`). All commit together or not at
   * all (AIV-P2-063): when queuing throws, the request stays a draft, "Not sent", and sending again retries. Audited.
   * Throws `EvidenceError('request_status')` unless a draft (so a second send sends nothing), `not_assessed` for a
   * request asking about the work (`asksAboutWork`) of someone held (AIV-P2-160: only questions and the "Practical facts"
   * block may go to them, AIV-P2-163), `nothing_to_request` for a request that asks nothing, or what `queueEmail` threw.
   */
  sendRequest(
    ctx: WorkspaceContext,
    requestId: string,
    send: { message: string; followUp: boolean; reason: string },
    queueEmail: QueueRequestEmail,
  ): Promise<SentRequest>;
  /**
   * Several drafts sent in one transaction, each as `sendRequest`, all or none (a bulk send, AIV-P1-039): every audit
   * entry comes after every other write. A `link` send (AIV-P1-204) queues nothing and records its channel; the person
   * sends the returned token's link themselves. It is followed up as an emailed one (AIV-P2-163): its reminders sealed
   * by the send's `sealReminders` when given, else none, and it turns quiet on the same schedule. Throws as `sendRequest` does, and nothing is saved.
   */
  sendRequests(ctx: WorkspaceContext, sends: RequestSend[]): Promise<SentRequest[]>;
  /**
   * "Copy link" and "Share on WhatsApp" on a draft (AIV-P2-163): its portal link's token, returned once, for the person
   * to send themselves. The draft stays a draft and the link opens nothing until the person confirms "I sent it", which
   * sends it with `sendRequests` (`channel: 'link'`, `portalToken`); calling again replaces the link. Nothing is sent,
   * queued or audited. Admins and recruiters. Throws `EvidenceError('request_status')` unless a draft, `not_assessed`
   * for a held person, and refuses a closed job.
   */
  prepareLink(ctx: WorkspaceContext, requestId: string): Promise<SentRequest>;
  /**
   * "Make a new link" (AIV-P1-204): replaces a waiting link request's portal token (sent, opened or quiet), or an
   * emailed one's once its link has expired (AIV-P2-163), returned once; the old link opens nothing. Admins and
   * recruiters. Audited (`evidence_request.link_reissued`) last. Throws `EvidenceError('request_status')` for an emailed
   * request whose link still opens, one no longer waiting, or a racing second reissue. `sealReminders` seals its
   * reminders still to come with the new link (AIV-P2-163), as `sendRequests` does.
   */
  reissuePortalLink(ctx: WorkspaceContext, requestId: string, sealReminders?: QueueRequestEmail): Promise<SentRequest>;
  /**
   * The workspace's sent requests whose email was not delivered (AIV-P1-170), oldest failure first: ids, the failure,
   * when, and the message as sent, for My desk. Admins and recruiters.
   */
  listUndeliveredRequests(ctx: WorkspaceContext): Promise<UndeliveredRequest[]>;
  /**
   * "Send again" (AIV-P1-170), only from a person's confirm: a sent request whose email was not delivered gets a new
   * email (`queueEmail`, in `ctx.tx`) with the message it was sent with and a new portal token, returned once; the old
   * link opens nothing. Admins and recruiters. Audited (`evidence_request.resent`) last. Throws
   * `EvidenceError('request_status')` for any other request or a racing second resend, which sends nothing.
   */
  resendRequest(ctx: WorkspaceContext, requestId: string, queueEmail: QueueRequestEmail): Promise<SentRequest>;
  /** The owner and admins (AIV-P2-213): the requests this member made that wait for an answer, drafts included. */
  listOpenRequestsOf(ctx: WorkspaceContext, userId: string): Promise<OpenRequestOf[]>;
  /**
   * The owner and admins (AIV-P2-213): `to` becomes who asked, so the answer reaches them. `alongside` (who the
   * reminders come from: notifications' `handOverRequestEmail`) runs before the audit entry, which is last. Throws
   * `EvidenceError('request_status')` when it was answered or closed, or is not `from`'s. The caller checks that `to`
   * may hold it (the workspaces contract's `whoMayHold`).
   */
  handOverRequest(
    ctx: WorkspaceContext,
    requestId: string,
    who: { from: string; to: string },
    alongside?: () => Promise<void>,
  ): Promise<void>;
  /** A person closes the request. Audited. Throws `EvidenceError('request_status')` when already closed. */
  closeRequest(ctx: WorkspaceContext, requestId: string): Promise<void>;
  /** Closes the job's open requests that have no answer yet, as closing the job does (AIV-P1-786). */
  closeUnansweredRequests(ctx: WorkspaceContext, jobId: string): Promise<void>;
  /** The request with its items, or null when the workspace has none. Admins and recruiters. */
  getRequest(ctx: WorkspaceContext, requestId: string): Promise<EvidenceRequestView | null>;
  /** The candidate's open (not closed) request for the job, or null. Admins and recruiters. */
  getOpenRequest(
    ctx: WorkspaceContext,
    candidateId: string,
    jobId: string,
  ): Promise<(EvidenceRequestView & RequestStateView) | null>;
  /**
   * The status chip's state alone for the candidate's open request on the job, or null (AIV-P2-163): admins, recruiters
   * and a hiring owner granted the job, never interviewers; never the message, items or answers.
   */
  getRequestState(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<RequestState | null>;
  /**
   * Each open (not closed) request of the job, one per candidate at most: the candidate, status, send time, reminders sent,
   * and the status chip's state and link expiry (AIV-P2-163), for the job's evidence by competency (AIV-P1-105). Admins
   * and recruiters.
   */
  listOpenRequests(ctx: WorkspaceContext, jobId: string): Promise<OpenRequestStatus[]>;
  /** `listOpenRequests` for several jobs in one read, by job id; a job with none is absent. Admins and recruiters. */
  listOpenRequestsForJobs(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, OpenRequestStatus[]>>;
  /**
   * The parts of a draft's message (AIV-P1-038), from `evidence.draftRequest`: one phrase per item, in the items'
   * order, citing that item, and two or three things the candidate could share. The model sees only the items (each
   * claim, and what would show it from "What would change this"), redacted: never the candidate's name, another
   * candidate or competency. `drafted` is null, for the caller's template, when a message is saved on the draft or the
   * model is unavailable or answers off the contract. Nothing is saved or sent. Admins and recruiters. Throws
   * `EvidenceError('request_status')` unless a draft. Reads and authorises in one `inWorkspace` transaction, then asks
   * the model with none open (AIV-P1-169). `again` ("Try again", AIV-P1-783) asks it also over a saved message.
   */
  draftRequestMessage(inWorkspace: InWorkspace, requestId: string, again?: boolean): Promise<RequestDraft>;
  /**
   * What an invitation to the job may name of the person's work (AIV-P2-157), from `evidence.draftInvitation`: at most
   * two phrases, each citing inspected evidence linked to the job. The model sees only that work, redacted: never a
   * claim, a score, an interview note, a reference or another person. Nothing is saved or sent. Admins and recruiters.
   * Reads and authorises in one `inWorkspace` transaction, then asks the model with none open (AIV-P1-169).
   */
  draftInvitation(inWorkspace: InWorkspace, target: { candidateId: string; jobId: string }): Promise<InvitationDraft>;
  /**
   * A person's edit of a draft's message, saved on the draft (AIV-P1-038); nothing is sent. Audited
   * (`evidence_request.edited`, never the text). Admins and recruiters. Throws `EvidenceError('request_status')` unless
   * a draft. From the assistant (AIV-P1-235), `connector` records the message as its preview's: `via: connector`.
   */
  saveRequestMessage(
    ctx: WorkspaceContext,
    requestId: string,
    message: string,
    connector?: { client: string; tool: string },
  ): Promise<void>;
  /**
   * Queues `RepositoryRefreshRequested.v1`: the worker re-reads the candidate's repository sources that are stale (last
   * checked more than 30 days ago, or pushed to since) and grades every read source's skill signals against the job's
   * approved rubric version. Admins and recruiters.
   */
  requestRepositoryRefresh(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<void>;
  /**
   * The candidate's repository skill grades for a rubric version (AIV-P1-072): one per read repository source, target
   * skill and competency, with up to six file citations and a reason code. The recruiter copy is in
   * `evidence.skillGrade` (`grade.<grade>`; `reason.<code>` for Strong and Partial, `noEvidence` with `filesInspected`, `unableToVerify` with `unableReason.<code>`). NO_EVIDENCE and
   * UNABLE_TO_VERIFY are never a negative signal or a reason to reject (AGENTS.md 1.6). Admins and recruiters.
   */
  listRepositorySkillGrades(
    ctx: WorkspaceContext,
    candidateId: string,
    rubricVersionId: string,
  ): Promise<SkillGradeView[]>;
  /**
   * The candidate's newest evidence mapping run for the job (AIV-P1-027), or null before one: the rubric version, the
   * prompt and model its links rest on, its evidence gaps (never negative evidence) and its "What would change this"
   * list (at most 3, each closing a gap or a capped item by id; `text` null when the model named no check).
   * The mapped items themselves come from `listEvidenceForCandidate`. Every role with a grant on the job.
   */
  getEvidenceMapping(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<EvidenceMappingView | null>;
  /**
   * The GitHub profiles the candidate's CV lists that could not be read (AIV-P1-179) or are not read yet (AIV-P1-256):
   * each expansion `not_expandable` or `pending`, by login, with that status; `expanded` ones are none. A claim with
   * nothing to inspect: never a source, never sent to assessment, so it changes no score. The login is candidate
   * personal data, for the profile page only. Every role with a grant on the job.
   */
  listListedProfiles(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<ListedProfile[]>;
  /**
   * The candidate's repositories still pending because Credalent's GitHub reader app is unavailable (AIV-P1-259), by id
   * and URL: a read status, never a score input, and not about the candidate's work. The URL is candidate personal data,
   * for the profile page only. Every role with a grant on the job.
   */
  listUnavailableRepositoryReads(
    ctx: WorkspaceContext,
    candidateId: string,
    jobId: string,
  ): Promise<{ sourceId: string; url: string }[]>;
  /**
   * Every repository and link read of the candidate (AIV-P1-469), repositories first, each with its own status: what
   * the profile says beside a link a member added ("Reading…"). A read status, never a score input. The URL is candidate
   * personal data, for the profile page only. Every role with a grant on the job.
   */
  listWorkLinks(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<WorkLinkRead[]>;
  /**
   * My desk's "answered your evidence request" items (AIV-P1-042): the member's own requests the candidate answered,
   * once the worker has turned the answers into evidence and read every file and link (none still pending), newest
   * first. A request leaves the list when a person closes it. Admins and recruiters.
   */
  listAnsweredRequests(ctx: WorkspaceContext): Promise<AnsweredRequest[]>;
  /**
   * "Answers to your request" on the profile (AIV-P1-276): the candidate's newest sent request for the job and her
   * answer per competency it asked about; null when none was sent. Every role granted the job; the file id and link
   * only for admins and recruiters.
   */
  getRequestAnswers(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<RequestAnswers | null>;
  /** A request's own questions and work sample (AIV-P2-163), in order: the preview's editor. Admins and recruiters. */
  listRequestQuestions(ctx: WorkspaceContext, requestId: string): Promise<RequestQuestion[]>;
  /**
   * A person's questions for a draft (AIV-P2-163), the whole list in its order (`questionsSchema`: at most 15, each
   * within its limits, else `EvidenceError('questions')`; a work sample for a competency off the approved rubric is
   * `not_on_rubric`). Nothing is sent. Audited `evidence_request.edited` with ids and counts, never text, last. Admins
   * and recruiters; anyone else is refused. Throws `request_status` unless a draft.
   */
  saveRequestQuestions(ctx: WorkspaceContext, requestId: string, questions: unknown): Promise<void>;
  /**
   * The "Practical facts" block on a draft (AIV-P2-163): which facts it asks (`factAsksSchema`, any of `FACT_ASKS`; none
   * removes it; `EvidenceError('fact_asks')` otherwise), never a value. The candidate's answers go to the application's
   * practical facts as hers when she sends (the app's portal, through intake); this module never holds them. Audited
   * `evidence_request.edited` with the parts' names, last. Admins and recruiters. Throws `request_status` unless a draft.
   */
  saveRequestFacts(ctx: WorkspaceContext, requestId: string, facts: unknown): Promise<void>;
  /**
   * A person's wording of one claim or competency ask on a draft (AIV-P2-163), keyed as the upload page keys the item:
   * the page shows it in place of the item's text. `request_item` for a link item or an id the draft does not hold,
   * `item_wording` off 1 to 500 characters. Audited `evidence_request.edited` with item ids only, last. Admins and
   * recruiters. Throws `request_status` unless a draft.
   */
  saveRequestItemWording(
    ctx: WorkspaceContext,
    requestId: string,
    competencyId: string,
    wording: string,
  ): Promise<void>;
  /**
   * "You told us" (AIV-P2-163): the questions of the candidate's newest sent request for the job and her answers, null
   * when none asked one. Never evidence, never scored. Every role granted the job; file ids and links only for a member
   * who may open raw files (AGENTS.md 1.9).
   */
  getQuestionAnswers(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<QuestionAnswers | null>;
  /**
   * A person's review of a work sample (AIV-P2-114): `{ rating, quote, note }` (`workReviewSchema`), the quote checked
   * against the stored answer (`work_quote`). Stores one `portal_submission` item at most Medium, once. Anyone who may
   * submit a scorecard on the job. Audited `work_sample.reviewed`, never the quote.
   */
  reviewWorkSample(
    ctx: WorkspaceContext,
    where: { candidateId: string; jobId: string; questionId: string },
    input: unknown,
  ): Promise<void>;
  /** What one claim or ask on a draft is asked to be shown with (AIV-P1-561), null for any work. Admins, recruiters. */
  saveRequestItemAsk(ctx: WorkspaceContext, requestId: string, competencyId: string, asksFor: unknown): Promise<void>;
  /**
   * What a person records of a received assessment or certificate (`credentialSchema`, AIV-P1-561); a certificate
   * checked on the issuer's page reads "Confirmed by the issuer". Admins and recruiters. Audited, ids only.
   */
  recordCredential(
    ctx: WorkspaceContext,
    where: { candidateId: string; jobId: string; sourceId: string },
    input: unknown,
  ): Promise<void>;
}

/** The window System health counts over (AIV-P5-023): `since` for failures, `recentSince` for the rate, today's bounds. */
export type BacklogWindow = { now: Date; since: Date; recentSince: Date; dayStart: Date; dayEnd: Date };
/** Work waiting, finished and failed since `since`, and finished since `recentSince`. Counts only. */
export type WorkCounts = { waiting: number; done: number; failed: number; recent: number };
/** `deferred`: CVs waiting for the next day's AI budget. `reads`: finished document reads since `since`. */
export type BacklogCounts = {
  cvs: WorkCounts & { deferred: number };
  checks: WorkCounts & { reads: { done: number; failed: number } };
  remindersToday: number;
};
export type EvidenceBacklog = { countsFor(workspaceId: string, window: BacklogWindow): Promise<BacklogCounts> };

/**
 * A mapping run as opaque ids, its prompt version and model, and its time (AIV-P2-252). `sourceIds`: the sources it
 * read or left out as too long; null for a run stored before its sources were.
 */
export type MappingRunFact = {
  id: string;
  candidateId: string;
  jobId: string;
  rubricVersionId: string;
  promptVersion: string;
  model: string;
  createdAt: Date;
  sourceIds: string[] | null;
};
/**
 * `changes`: when a person changed the evidence (an item's level, a contradiction resolved on a run), with the run that
 * wrote it; `mappingId` is null for an item recorded from its source. Ids and times only.
 */
export type MappingRunFacts = {
  runs: MappingRunFact[];
  changes: { mappingId: string | null; candidateId: string; at: Date }[];
};
/**
 * The operator console's read of mapping runs (ADR-012 point 6), in the workspace's own scope as the app role. The
 * caller passes the audit log's `evidence.level_changed` entries as item ids and times; the runs they belong to come back.
 * Only `server/operator.ts` calls it, and hands the facts to the assessment module, which returns counts.
 */
export type MappingRunReads = {
  factsFor(workspaceId: string, levelChanges: readonly { itemId: string; at: Date }[]): Promise<MappingRunFacts>;
  /** How many people-and-jobs were mapped at or after `since` (AIV-P2-253): a count only. */
  assessedSince(workspaceId: string, since: Date): Promise<number>;
};
