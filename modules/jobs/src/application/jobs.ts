import type { NewEntry } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import {
  recruits,
  ForbiddenError,
  JOBS_IN_REACH,
  type Action,
  type Client,
  type JobResource,
  type SetJobOwnerInput,
  type WorkspaceContext,
} from '@credalent/workspaces';
import {
  codeAnchorsOf,
  competencyGuide,
  nameKey,
  offeredJobTypes,
  type CatalogueVersion,
  type CompetencyCodeAnchors,
  type CompetencyGuide,
} from '../domain/catalogue.ts';
import {
  approvesAs,
  assertTransition,
  assertValidCompetencies,
  assertValidPayBand,
  changedDetails,
  describeChanges,
  editsInPlace,
  JobError,
  assertJobOpen,
  nextAction,
  rebalanceWeights,
  toPublicListing,
  validApplicationDays,
  validPublicDescriptor,
  autoListDescriptor,
  validDeadline,
  validFacts,
  validSeniority,
  validReason,
  validApprovalReason,
  validReturnNote,
  type Competency,
  type Contract,
  type DeskJob,
  type Job,
  type JobDetails,
  type JobHeader,
  type JobStage,
  type PublicListing,
  type Rubric,
  type RubricApproval,
  type RubricToApprove,
  type RubricVersion,
  type WorkPattern,
} from '../domain/job.ts';
import {
  APPLICATIONS_TIME_ZONE,
  dayIn,
  type ApplicationDays,
  type ApplicationDaysInput,
} from '../domain/applications.ts';
import { slugFor } from '../domain/public-job.ts';
import type { SkillRequirement, StoredSkillRequirement } from '../domain/rubric-skills.ts';
import {
  checkSkills,
  sameRequirements,
  skillUpgradePreview,
  snapshotSkills,
  viewSkills,
  withoutSnapshot,
  type RubricVersionSkills,
  type SkillLibraryPort,
  type SkillStore,
  type SkillUpgradePreview,
} from './rubric-skills.ts';

/** What an approver confirmed besides the version itself (AIV-P1-781). */
export type ApproveOptions = {
  /** The copy the approver read; an older one is `JobError('stale')`. */
  revision?: number | undefined;
  /** Runs in the same transaction before the audit write. */
  alongside?: () => Promise<void>;
  /** Hides the job in the same transaction, so it is never listed, not even for a moment. Needs `job.publish`. */
  keepOffJobsPage?: boolean | undefined;
  /**
   * The preview showed them that candidates read each competency's evidence as written: only then does it reach them.
   * Nothing for an agency client's job, which keeps the general sentence.
   */
  evidenceShown?: boolean | undefined;
};

/** A job as another module needs it to authorise and join a batch of its own rows (AIV-P1-574). */
export type JobAccess = JobResource & {
  clientId: string | null;
  stage: JobStage;
  /** Its approved rubric version; null while none is approved. */
  approvedVersionId: string | null;
};
/** A job's approved rubric version, its competencies in order. */
export type ApprovedRubricNames = {
  jobId: string;
  id: string;
  competencies: { id: string; name: string }[];
};

/** A mandatory competency of an approved version, with its required skills' names and aliases (AIV-P2-159). */
export type MustHaveNames = { id: string; name: string; evidenceExpected: string; skills: string[] };

/**
 * The store over one workspace-scoped transaction. Every method filters by `workspaceId`, and every job read also by
 * the transaction's job scope (ADR-005 point 6), so a hiring owner's query returns only granted jobs.
 */
export type JobStore = SkillStore & {
  /** `createRequestId`: the Add a job page's id for this save (AIV-P1-481); null for any other job. */
  insertJob(job: Job, createRequestId?: string): Promise<void>;
  /** Links the file a new job's description was read from (AIV-P1-670); one per job. */
  attachSourceFile(workspaceId: string, jobId: string, fileId: string, at: Date): Promise<void>;
  /** The job a save with this request id created, once that save committed; null when none did. */
  jobForRequest(workspaceId: string, requestId: string): Promise<Job | null>;
  getJob(workspaceId: string, jobId: string, opts?: { lock: boolean | 'share' }): Promise<Job | null>;
  listJobs(workspaceId: string): Promise<Job[]>;
  /** Of `jobIds`, the jobs in the transaction's job scope, each with its approved rubric version's id. */
  jobAccess(workspaceId: string, jobIds: readonly string[]): Promise<JobAccess[]>;
  /** The approved version of each of those jobs, its competencies in position order; jobs with none are absent. */
  approvedRubrics(workspaceId: string, jobIds: readonly string[]): Promise<ApprovedRubricNames[]>;
  /** Those versions' competencies (of `type`, or all) in position order, and every skill requirement of the versions. */
  competencyTerms(
    workspaceId: string,
    jobIds: readonly string[],
    type?: 'mandatory',
  ): Promise<{
    competencies: { jobId: string; versionId: string; id: string; name: string; evidenceExpected: string }[];
    skills: (Pick<StoredSkillRequirement, 'skillKey' | 'source' | 'competencies' | 'snapshot'> & {
      versionId: string;
    })[];
  }>;
  /** Per job with any rubric version: whether one is approved, and the latest version's status. */
  rubricStates(workspaceId: string): Promise<{ jobId: string; approved: boolean; latest: RubricVersion['status'] }[]>;
  /** The job's highest-numbered version, or null when it has none. */
  latestVersion(workspaceId: string, jobId: string): Promise<RubricVersion | null>;
  getVersion(workspaceId: string, versionId: string): Promise<RubricVersion | null>;
  /** Every version of the job, newest first. */
  listVersions(workspaceId: string, jobId: string): Promise<RubricVersion[]>;
  approvedVersion(workspaceId: string, jobId: string): Promise<RubricVersion | null>;
  competencies(workspaceId: string, versionId: string): Promise<Competency[]>;
  /** The version's competencies by id and name, in position order (AIV-P1-190). */
  competencyNames(
    workspaceId: string,
    versionId: string,
  ): Promise<{ id: string; name: string; packKey: string | null; packVersion: number | null }[]>;
  insertVersion(version: RubricVersion, competencies: Competency[]): Promise<void>;
  /** Replaces a not-yet-approved version's statement, note, revision and competencies, and sets it back to draft. */
  replaceDraft(version: RubricVersion, competencies: Competency[]): Promise<void>;
  setHiringOwner(workspaceId: string, jobId: string, hiringOwnerUserId: string | null): Promise<void>;
  setDetails(workspaceId: string, jobId: string, details: JobDetails): Promise<void>;
  /**
   * Sets the stage and when it changed (`at`, also the close time when `closed`, cleared otherwise); `stageBeforeClose`
   * is kept only while the job is closed, and cleared otherwise.
   */
  setStage(
    workspaceId: string,
    jobId: string,
    stage: JobStage,
    at: Date,
    stageBeforeClose?: JobStage | null,
  ): Promise<void>;
  /** Sets whether the job is listed on the candidate site, with its descriptor and publish time. */
  setPublication(
    workspaceId: string,
    jobId: string,
    publication: Pick<Job, 'published' | 'publicDescriptor' | 'publishedAt'> &
      Partial<Pick<Job, 'contract' | 'workPattern'> & ApplicationDays>,
  ): Promise<void>;
  /**
   * Writes the job's public listing (AIV-P3-002), open. A job published before keeps its first slug, so its links
   * keep working; everything else is replaced.
   */
  upsertPublicJob(row: PublicJobRow): Promise<void>;
  /** The slug of the job's public listing, or null when it was never published. */
  publicSlug(workspaceId: string, jobId: string): Promise<string | null>;
  setCodeReading(workspaceId: string, jobId: string, on: boolean): Promise<void>;
  /** Hides the job from the candidate site, or shows it again (AIV-P1-668); its link and application days stay. Also
   * kept on an unanswered "Remove", so an accepted appeal puts the job back that way (AIV-P5-062). */
  setHidden(workspaceId: string, jobId: string, hidden: boolean): Promise<void>;
  /**
   * Gives candidates each competency's evidence as the version words it, where it has no wording of their own yet.
   * Before the approval freezes it.
   */
  showEvidenceToCandidates(workspaceId: string, versionId: string): Promise<void>;
  /** Sets the job's own public slug (AIV-P1-668). */
  setPublicSlug(workspaceId: string, jobId: string, slug: string): Promise<void>;
  /** Puts the job's open public listing on the candidate site's list, or takes it off without closing it. */
  setPublicJobListed(workspaceId: string, jobId: string, listed: boolean): Promise<void>;
  /** Marks the job's public listing as no longer open. */
  closePublicJob(workspaceId: string, jobId: string): Promise<void>;
  /** Hides (or shows again) every public listing of the workspace, open or not, without changing `open`. */
  pausePublicJobs(workspaceId: string, paused: boolean): Promise<void>;
  setStatus(
    workspaceId: string,
    versionId: string,
    status: RubricVersion['status'],
    change?: Partial<
      Pick<RubricVersion, 'approvedBy' | 'approvedAt' | 'submittedBy' | 'returnNote' | 'libraryRevision'>
    > & {
      submittedAt?: Date;
    },
  ): Promise<void>;
  /** Per visible job: the version awaiting approval, and any version approved at or after `approvedSince`. */
  rubricApprovals(
    workspaceId: string,
    approvedSince: Date,
  ): Promise<(Omit<RubricApproval, 'status'> & { status: RubricVersion['status']; approvedBy: string | null })[]>;
  /** Each job's open draft or returned version, oldest job first (AIV-P1-084). */
  openRubrics(workspaceId: string): Promise<RubricToApprove[]>;
  /** Deletes every job of the workspace and its rubrics and listings; false, deleting nothing, if any is not synthetic. */
  deleteSyntheticJobs(workspaceId: string): Promise<boolean>;
};

export type Ports = {
  storeFor(tx: Tx): JobStore;
  /** The workspaces contract's `authorize`: role, and for job-scoped roles a job grant (ADR-005 point 6). */
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** The workspaces contract's `listClients`, to check a job's client belongs to the workspace. */
  listClients(ctx: WorkspaceContext): Promise<Client[]>;
  /** The workspaces contract's `clientName`: the client of a job the caller sees, for the listing's guard (AIV-P1-668). */
  clientName(ctx: WorkspaceContext, job: JobResource): Promise<string | null>;
  /**
   * The workspaces contract's `setJobOwner` (AIV-P1-056): the hiring owner gets the job's grant, the previous one loses
   * it. Refuses an owner who is not an active hiring owner.
   */
  setJobOwner(ctx: WorkspaceContext, input: SetJobOwnerInput): Promise<void>;
  /** The workspaces contract's `holdMembers`: the members until commit, before a job row, as a removal takes them. */
  holdMembers(ctx: WorkspaceContext): Promise<void>;
  /** The workspaces contract's `keepNewJob` (AIV-P2-215): a recruiter in a group keeps the job they add. */
  keepNewJob(ctx: WorkspaceContext, job: { jobId: string; clientId: string | null }): Promise<void>;
  /** The latest published catalogue (ADR-013 point 15), or published version `version`, read in `ctx.tx`. */
  publishedCatalogue(ctx: WorkspaceContext, version?: number): Promise<CatalogueVersion>;
  /**
   * The skills a rubric may require at a catalogue version, with the workspace's library on top (AIV-P1-560). Reads the
   * workspace's definitions in `ctx.tx`; the caller has authorised the job, so it checks no role itself.
   */
  skillLibrary: SkillLibraryPort;
  /** Whether the context's workspace is flagged synthetic (AGENTS.md 1.1). */
  isSyntheticWorkspace(ctx: WorkspaceContext): Promise<boolean>;
  /**
   * Writes `RubricApproved.v1` to the jobs outbox in `ctx.tx`, so it commits only with the approval; it is what starts
   * assessment (AIV-P1-031). Nothing else publishes it.
   */
  publishRubricApproved(ctx: WorkspaceContext, event: RubricApprovedEvent): Promise<void>;
  /**
   * Writes `RubricSubmitted.v1` in `ctx.tx` when a guide is sent to the hiring owner, or a waiting one gets a new owner
   * (AIV-P2-179).
   */
  publishRubricSubmitted(
    ctx: WorkspaceContext,
    event: { jobId: string; rubricVersionId: string; occurredAt: Date },
  ): Promise<void>;
  /** Writes `JobCodeReadingOn.v1` to the jobs outbox in `ctx.tx` (AIV-P1-194). */
  publishCodeReadingOn(ctx: WorkspaceContext, event: { jobId: string; occurredAt: Date }): Promise<void>;
  /** Writes `JobReopened.v1` to the jobs outbox in `ctx.tx` (AIV-P1-747). */
  publishReopened(ctx: WorkspaceContext, event: { jobId: string; occurredAt: Date }): Promise<void>;
  /** Writes `JobPublished.v1` or `JobUnpublished.v1` to the jobs outbox in `ctx.tx` (AIV-P1-015). */
  publishListingChange(
    ctx: Pick<WorkspaceContext, 'tx' | 'workspaceId'>,
    event: { listed: boolean; jobId: string; occurredAt: Date },
  ): Promise<void>;
  /** The audit contract's `record` in `ctx.tx`; always the last write before commit (AGENTS.md 3.6). */
  audit(ctx: WorkspaceContext, entry: NewEntry): Promise<void>;
  newId(): string;
  now(): Date;
  /** Approving a rubric lists the job on the candidate site (`autoList`); off where sending is off (the pilot). */
  autoListing?: boolean;
  /** The context's workspace name, the auto-listed job's employer. */
  workspaceName?(ctx: WorkspaceContext): Promise<string | null>;
};

/** What the new-job form knows. Its server action validates the shape with zod (AGENTS.md 3.7). */
export type CreateJobInput = Pick<Job, 'title' | 'jobType' | 'description' | 'synthetic'> &
  Partial<
    Pick<
      Job,
      | 'team'
      | 'clientId'
      | 'location'
      | 'hiringOwnerUserId'
      | 'payBand'
      | 'seniority'
      | 'workPattern'
      | 'notes'
      | 'facts'
      | 'applicationsCloseOn'
    >
  >;

/** The assistant ("Claude") and MCP tool a change came through (AIV-P1-230, ADR-021 point 5), for its audit entry. */
export type Connector = { client: string; tool: string };

/**
 * A new job with its first rubric's competencies, in display order (AIV-P1-010). `requestId`: the page's id for this
 * save (AIV-P1-481); the same id again returns the job it created and writes nothing.
 */
export type CreateJobWithDraftRubricInput = CreateJobInput & {
  competencies: Competency[];
  requestId?: string;
  /** Skills the recruiter kept from the draft's suggestions (AIV-P1-560); each sits under a competency of the rubric. */
  skills?: SkillRequirement[];
  /**
   * Stores the PDF or Word file the description was read from and returns its id (AIV-P1-670). Called once, in this
   * transaction, only when a new job is made: a refused save or a retried one stores nothing.
   */
  sourceFile?: () => Promise<string>;
};

/**
 * A rubric as the recruiter saves it; competencies in display order. `base` is the version the editor opened (the open
 * draft, or the approved version when none is open) and its revision; a save from an older copy is refused. With no
 * `changeNote`, the note is written from the changes to the approved version.
 */
export type SaveRubricInput = {
  successStatement: string;
  changeNote?: string | null;
  competencies: Competency[];
  base?: { versionId: string; revision: number };
  /**
   * The skills the job requires (AIV-P1-560). Left out keeps the version's own (a new version starts from the approved
   * one's); `[]` clears them. Never changes a competency weight.
   */
  skills?: SkillRequirement[];
};

/** One row of the candidate site's read model, as the publishing transaction writes it. */
export type PublicJobRow = {
  jobId: string;
  workspaceId: string;
  slug: string;
  listing: PublicListing & { descriptor: string };
  postedAt: Date;
  /** False while the job is hidden (AIV-P1-668). */
  listed: boolean;
};

/** RubricApproved.v1's payload: opaque ids only (AGENTS.md 3.1). */
export type RubricApprovedEvent = {
  jobId: string;
  rubricVersionId: string;
  supersededVersionId: string | null;
  occurredAt: Date;
};

/** How long an approval stays on the desk as done. shortcut: fixed at a week; desk queues (AIV-P2-017) replace it. */
const DONE_ON_DESK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * What the recruiter confirms in the publish preview: the descriptor, and the contract and work pattern candidates see
 * (AIV-P1-374), null or absent when not stated; the application days (AIV-P3-017), absent to keep the job's.
 */
export type PublishJobInput = {
  publicDescriptor: string;
  contract?: Contract | null;
  workPattern?: WorkPattern | null;
} & ApplicationDaysInput;

export const resourceOf = (job: Job): JobResource => ({ jobId: job.id, clientId: job.clientId });

/** Pay and visa facts are for admins and recruiters only (AIV-P1-687): every job read for a person goes through this. */
function shownTo<J extends Job>({ role }: Pick<WorkspaceContext, 'role'>, job: J): J {
  if (recruits(role) || !job.facts) return job;
  const { salary: _salary, bonus: _bonus, visa: _visa, ...facts } = job.facts;
  return { ...job, facts };
}

/**
 * The application days `input` sets (AIV-P3-017), validated; null when it leaves both as the job has them, so setting
 * the same days again writes nothing. A day left out keeps the job's.
 */
function changedDays(job: Job, input: ApplicationDaysInput): ApplicationDays | null {
  const next = validApplicationDays({
    applicationsOpenOn: input.applicationsOpenOn === undefined ? job.applicationsOpenOn : input.applicationsOpenOn,
    applicationsCloseOn: input.applicationsCloseOn === undefined ? job.applicationsCloseOn : input.applicationsCloseOn,
  });
  return next.applicationsOpenOn === job.applicationsOpenOn && next.applicationsCloseOn === job.applicationsCloseOn
    ? null
    : next;
}

/**
 * Takes a published job off the candidate site (AIV-P1-015): unpublished with its descriptor kept, its listing closed,
 * `JobUnpublished.v1` queued. Never a delete: applications, candidates and scores are untouched. The caller has
 * authorised and locked the job, and audits; the operator's "Remove" in moderation (#530) takes the same path.
 */
export async function unlist(
  { storeFor, publishListingChange }: Pick<Ports, 'storeFor' | 'publishListingChange'>,
  ctx: Pick<WorkspaceContext, 'tx' | 'workspaceId'>,
  job: Job,
  at: Date,
) {
  const store = storeFor(ctx.tx);
  await store.setPublication(ctx.workspaceId, job.id, {
    published: false,
    publicDescriptor: job.publicDescriptor,
    publishedAt: job.publishedAt,
  });
  await store.closePublicJob(ctx.workspaceId, job.id);
  await publishListingChange(ctx, { listed: false, jobId: job.id, occurredAt: at });
}

/**
 * The job's own public slug (AIV-P1-668), set at creation; a job made before that keeps the slug of its old listing, or
 * gets one now, and stores it.
 */
export async function slugOf(
  { storeFor, newId }: Pick<Ports, 'storeFor' | 'newId'>,
  ctx: Pick<WorkspaceContext, 'tx' | 'workspaceId'>,
  job: Pick<Job, 'id' | 'title' | 'publicSlug'>,
): Promise<string> {
  if (job.publicSlug) return job.publicSlug;
  const store = storeFor(ctx.tx);
  const slug = (await store.publicSlug(ctx.workspaceId, job.id)) ?? slugFor(job.title, newId().slice(-12));
  await store.setPublicSlug(ctx.workspaceId, job.id, slug);
  return slug;
}

/**
 * Writes the job's public listing from a rubric version, in the same transaction (AIV-P3-002). The slug's tail is the
 * last 48 random bits of a fresh UUIDv7 (its head is a timestamp): unique across every workspace's same-titled jobs in
 * practice, and says nothing about the job's id. The slug is the job's own (`slugOf`); the listing is unlisted while the job is hidden.
 */
export async function writeListing(
  { storeFor, newId }: Pick<Ports, 'storeFor' | 'newId'>,
  ctx: Pick<WorkspaceContext, 'tx' | 'workspaceId'>,
  job: Job,
  versionId: string,
  publicDescriptor: string,
  postedAt: Date,
) {
  const store = storeFor(ctx.tx);
  const listing = toPublicListing({ ...job, publicDescriptor }, await store.competencies(ctx.workspaceId, versionId));
  await store.upsertPublicJob({
    jobId: job.id,
    workspaceId: ctx.workspaceId,
    slug: await slugOf({ storeFor, newId }, ctx, job),
    listing: { ...listing, descriptor: publicDescriptor },
    postedAt,
    listed: !job.hiddenFromCandidates,
  });
}

/**
 * Lists a job with an approved rubric on the candidate site without a manual publish (owner, 18 Dec 2026): every job
 * that is not closed or past its close day, a client's job too (a hidden one is written unlisted, so its link works), under the workspace's name; the client's name
 * must not appear in anything candidates read (`autoListDescriptor`, AGENTS.md 1.9). Audited `job.published` with
 * `via: auto` (or the backfill's own `via`); `names_client` says nothing was listed for that reason.
 */
export async function autoList(
  ports: Pick<Ports, 'storeFor' | 'newId' | 'publishListingChange'>,
  ctx: Pick<WorkspaceContext, 'tx' | 'workspaceId'>,
  job: Job,
  versionId: string,
  o: { workspaceName: string; clientName: string | null; at: Date; via?: string },
  audit: (entry: NewEntry) => Promise<void>,
): Promise<'listed' | 'names_client' | 'skipped'> {
  // A hidden job that was listed before (unpublished, removed by moderation, closed) keeps its link shut: only a job
  // hidden before its first approval is written, unlisted.
  if (job.published || (job.hiddenFromCandidates && job.publishedAt)) return 'skipped';
  const store = ports.storeFor(ctx.tx);
  const { descriptor, namesClient } = autoListDescriptor(job, {
    workspaceName: o.workspaceName,
    clientName: o.clientName,
    today: dayIn(o.at, APPLICATIONS_TIME_ZONE),
    shown: toPublicListing(job, await store.competencies(ctx.workspaceId, versionId)),
  });
  if (!descriptor) return namesClient ? 'names_client' : 'skipped';
  await store.setPublication(ctx.workspaceId, job.id, {
    published: true,
    publicDescriptor: descriptor,
    publishedAt: o.at,
  });
  await writeListing(ports, ctx, job, versionId, descriptor, o.at);
  if (!job.hiddenFromCandidates)
    await ports.publishListingChange(ctx, { listed: true, jobId: job.id, occurredAt: o.at });
  await audit({
    action: 'job.published',
    subject: { type: 'job', id: job.id },
    before: { published: false },
    after: {
      published: true,
      publicDescriptor: descriptor,
      via: o.via ?? 'auto',
      ...(job.hiddenFromCandidates && { listed: false }),
    },
  });
  return 'listed';
}

export function jobsUseCases({
  storeFor,
  authorize,
  listClients,
  clientName,
  setJobOwner,
  holdMembers,
  keepNewJob,
  publishedCatalogue,
  isSyntheticWorkspace,
  publishRubricApproved,
  publishRubricSubmitted,
  publishListingChange,
  publishCodeReadingOn,
  publishReopened,
  skillLibrary,
  audit,
  newId,
  now,
  autoListing = false,
  workspaceName = async () => null,
}: Ports) {
  /** The job if the context may see it (row-level security and the repository hide the rest), else `not_found`. */
  async function visibleJob(
    ctx: WorkspaceContext,
    jobId: string,
    action: Action,
    lock: boolean | 'share' = false,
  ): Promise<Job> {
    const job = await storeFor(ctx.tx).getJob(ctx.workspaceId, jobId, { lock });
    if (!job) throw new JobError('not_found');
    await authorize(ctx, action, resourceOf(job));
    return job;
  }

  /** Whether text candidates would read on this job's listing names its client (AGENTS.md 1.9); false for a team's job. */
  async function namesItsClient(ctx: WorkspaceContext, job: Job, versionId: string, descriptor: string) {
    const name = job.clientId ? await clientName(ctx, resourceOf(job)) : null;
    if (!name) return false;
    const shown = toPublicListing(job, await storeFor(ctx.tx).competencies(ctx.workspaceId, versionId));
    const open = { stage: 'defining_rubric', applicationsCloseOn: null } as const;
    return autoListDescriptor(open, { workspaceName: descriptor, today: '', clientName: name, shown }).namesClient;
  }

  /**
   * Writes the published job's public listing from its approved rubric (AIV-P3-002).
   * shortcut: a job published before AIV-P3-002 has no listing until it is published again or its next rubric version
   * is approved (no publish screen existed, so none is expected); a migration cannot backfill, as FORCE RLS hides
   * every workspace's jobs from the migrator.
   */
  const writePublicJob = async (
    ctx: WorkspaceContext,
    job: Job,
    versionId: string,
    descriptor: string,
    postedAt: Date,
  ) => {
    // A rewrite (an edit, a new guide version) is checked again: text that now names the client hides the job.
    if (!job.hiddenFromCandidates && (await namesItsClient(ctx, job, versionId, descriptor))) {
      await storeFor(ctx.tx).setHidden(ctx.workspaceId, job.id, true);
      job = { ...job, hiddenFromCandidates: true };
      await audit(ctx, {
        action: 'job.hidden',
        subject: { type: 'job', id: job.id },
        before: { hidden: false },
        after: { hidden: true, via: 'client_name' },
      });
    }
    await writeListing({ storeFor, newId }, ctx, job, versionId, descriptor, postedAt);
  };

  /** Hides the job from the candidate site (AIV-P1-668), its link kept; the caller has authorised, locked and audits. */
  async function hide(ctx: WorkspaceContext, job: Job) {
    const store = storeFor(ctx.tx);
    await store.setHidden(ctx.workspaceId, job.id, true);
    if (!job.published) return;
    await store.setPublicJobListed(ctx.workspaceId, job.id, false);
    await publishListingChange(ctx, { listed: false, jobId: job.id, occurredAt: now() });
  }
  const auditHidden = (ctx: WorkspaceContext, jobId: string) =>
    audit(ctx, {
      action: 'job.hidden',
      subject: { type: 'job', id: jobId },
      before: { hidden: false },
      after: { hidden: true },
    });

  /** Lists the job if the rules allow (`autoList`), under the workspace's name; a no-op where sending is off (the pilot). */
  async function relist(ctx: WorkspaceContext, job: Job, versionId: string, at: Date) {
    if (!autoListing) return 'skipped';
    return autoList(
      { storeFor, newId, publishListingChange },
      ctx,
      job,
      versionId,
      {
        workspaceName: (await workspaceName(ctx)) ?? '',
        clientName: job.clientId ? await clientName(ctx, resourceOf(job)) : null,
        at,
      },
      (e) => audit(ctx, e),
    );
  }

  const auditDays = (ctx: WorkspaceContext, job: Job, after: ApplicationDays) =>
    audit(ctx, {
      action: 'job.application_dates_changed',
      subject: { type: 'job', id: job.id },
      before: { applicationsOpenOn: job.applicationsOpenOn, applicationsCloseOn: job.applicationsCloseOn },
      after,
    });

  /** A job added with a close day (AIV-P1-775) records it as a change of days does, from none. */
  const auditNewDays = async (ctx: WorkspaceContext, job: Job) => {
    if (job.applicationsCloseOn === null) return;
    await auditDays(
      ctx,
      { ...job, applicationsCloseOn: null },
      { applicationsOpenOn: null, applicationsCloseOn: job.applicationsCloseOn },
    );
  };

  /** Takes a published job off the candidate site and audits it; the caller has authorised and locked the job. */
  async function takeDown(ctx: WorkspaceContext, job: Job) {
    await unlist({ storeFor, publishListingChange }, ctx, job, now());
    await audit(ctx, {
      action: 'job.unpublished',
      subject: { type: 'job', id: job.id },
      before: { published: true },
      after: { published: false },
    });
  }

  /**
   * A version the context may approve or return, locked through its job row so decisions on one job run one after the
   * other: `rubric.approve` (admins, recruiters and granted hiring owners), then only the job's own hiring owner, an
   * admin or a recruiter (ADR-014). A draft or returned version is approved directly only by an admin or recruiter: the
   * hiring owner decides only what was sent to them.
   */
  async function decidable(ctx: WorkspaceContext, versionId: string, to: 'approved' | 'returned', revision?: number) {
    const store = storeFor(ctx.tx);
    const found = await store.getVersion(ctx.workspaceId, versionId);
    if (!found) throw new JobError('not_found');
    const job = await visibleJob(ctx, found.jobId, 'rubric.approve', true);
    const actingAs = approvesAs(ctx.role, ctx.userId, job);
    if (!actingAs) throw new ForbiddenError();
    const version = await store.getVersion(ctx.workspaceId, versionId);
    if (!version) throw new JobError('not_found');
    // Authorised first, so a refused caller always gets 403: a hiring owner decides only a version sent to them, and
    // only the job's hiring owner returns one (a recruiter would edit it instead).
    if (version.status !== 'awaiting_approval' && ctx.role === 'hiring_owner') throw new ForbiddenError();
    if (to === 'returned' && actingAs !== 'owner') throw new ForbiddenError();
    assertJobOpen(job);
    if (revision !== undefined && version.revision !== revision) throw new JobError('stale');
    assertTransition(version.status, to);
    return { job, version, actingAs };
  }

  /**
   * Validates and inserts a new job at stage "defining rubric"; the caller has authorised `job.create` and audits. The
   * job type must be one the published catalogue offers: a retired one stays on old jobs but starts no new one.
   */
  async function insertNewJob(
    ctx: WorkspaceContext,
    input: CreateJobInput,
    catalogue: CatalogueVersion,
    requestId?: string,
  ): Promise<Job> {
    const title = input.title.trim();
    if (!title) throw new JobError('title');
    if (!offeredJobTypes(catalogue).some((t) => t.key === input.jobType)) throw new JobError('job_type');
    const payBand = input.payBand ?? null;
    assertValidPayBand(payBand);
    const clientId = input.clientId ?? null;
    // listClients checks client.manage, which allows the same roles as job.create.
    if (clientId && !(await listClients(ctx)).some((c) => c.id === clientId && !c.archivedAt))
      throw new JobError('client_not_found');
    const job: Job = {
      id: newId(),
      workspaceId: ctx.workspaceId,
      title,
      jobType: input.jobType,
      description: input.description.trim(),
      team: input.team?.trim() || null,
      clientId,
      location: input.location?.trim() || null,
      hiringOwnerUserId: input.hiringOwnerUserId ?? null,
      stage: 'defining_rubric',
      stageBeforeClose: null,
      published: false,
      publicDescriptor: null,
      publishedAt: null,
      contract: null,
      workPattern: input.workPattern ?? null,
      payBand,
      synthetic: input.synthetic,
      createdBy: ctx.userId,
      createdAt: now(),
      stageChangedAt: now(),
      closedAt: null,
      nextDeadline: null,
      ...validApplicationDays({ applicationsOpenOn: null, applicationsCloseOn: input.applicationsCloseOn ?? null }),
      seniority: validSeniority(input.seniority ?? null),
      // Its public address from the day it exists (AIV-P1-668); no listing, so no page, until a guide is approved.
      publicSlug: slugFor(title, newId().slice(-12)),
      hiddenFromCandidates: false,
      notes: input.notes?.trim() || null,
      facts: validFacts(input.facts),
    };
    // Before the insert: the job-scope policy checks the new row against the caller's scope.
    await keepNewJob(ctx, { jobId: job.id, clientId });
    await storeFor(ctx.tx).insertJob(job, requestId);
    return job;
  }

  /**
   * The new job's hiring owner gets its grant, and only it (AIV-P1-056); setJobOwner refuses anyone but an active hiring
   * owner. Called after the job's own writes, so only audit entries follow (AGENTS.md 3.6).
   */
  async function grantOwner(ctx: WorkspaceContext, job: Job) {
    if (job.hiringOwnerUserId)
      await setJobOwner(ctx, { jobId: job.id, previousOwnerId: null, ownerId: job.hiringOwnerUserId });
  }

  /** Each job's approved competencies with their required skills' names and aliases; `type` narrows to the must-haves. */
  async function termsOf(ctx: WorkspaceContext, jobIds: readonly string[], type?: 'mandatory') {
    const { competencies, skills } = await storeFor(ctx.tx).competencyTerms(ctx.workspaceId, jobIds, type);
    // Aliases live in the catalogue, not in the approval's snapshot: today's, read only when some skill is required.
    const library = skills.length ? (await skillLibrary(ctx, await publishedCatalogue(ctx))).skills : [];
    const aliasesOf = new Map(library.map((s) => [`${s.source}:${s.key}`, s.aliases]));
    const terms = new Map<string, MustHaveNames[]>();
    for (const { jobId, versionId, ...competency } of competencies) {
      const required = skills.filter(
        (s) => s.versionId === versionId && s.competencies.some((c) => nameKey(c) === nameKey(competency.name)),
      );
      const names = required.flatMap((s) => [
        s.snapshot?.name ?? s.skillKey,
        ...(aliasesOf.get(`${s.source}:${s.skillKey}`) ?? []),
      ]);
      terms.set(jobId, [...(terms.get(jobId) ?? []), { ...competency, skills: names }]);
    }
    return terms;
  }

  /** A guide already waiting for a yes is news to whoever just became the job's hiring owner (AIV-P2-179). */
  async function tellGuideWaits(ctx: WorkspaceContext, jobId: string) {
    const versions = await storeFor(ctx.tx).listVersions(ctx.workspaceId, jobId);
    const waiting = versions.find((v) => v.status === 'awaiting_approval');
    if (waiting) await publishRubricSubmitted(ctx, { jobId, rubricVersionId: waiting.id, occurredAt: now() });
  }

  return {
    async createJob(ctx: WorkspaceContext, input: CreateJobInput, connector?: Connector): Promise<Job> {
      await authorize(ctx, 'job.create');
      const job = await insertNewJob(ctx, input, await publishedCatalogue(ctx));
      await grantOwner(ctx, job);
      await audit(ctx, {
        action: 'job.created',
        subject: { type: 'job', id: job.id },
        after: {
          clientId: job.clientId,
          hiringOwnerUserId: job.hiringOwnerUserId,
          ...(connector && { via: 'connector', client: connector.client, tool: connector.tool }),
        },
      });
      await auditNewDays(ctx, job);
      return job;
    },

    /**
     * Saves a new job with its first rubric (AIV-P1-010), in the one transaction: the job, version 1 as a draft and its
     * competencies in display order, weights rebalanced to total 100. Nothing is written when any of it is refused.
     */
    /** Whether the save with this request id already made its job (AIV-P1-481). Access as `createJobWithDraftRubric`. */
    async savedForRequest(ctx: WorkspaceContext, requestId: string): Promise<boolean> {
      await authorize(ctx, 'job.create');
      return !!(await storeFor(ctx.tx).jobForRequest(ctx.workspaceId, requestId));
    },

    async createJobWithDraftRubric(
      ctx: WorkspaceContext,
      input: CreateJobWithDraftRubricInput,
    ): Promise<{ job: Job; rubricVersion: RubricVersion }> {
      await authorize(ctx, 'job.create');
      const store = storeFor(ctx.tx);
      // A double submit or a retry of a save that went through (AIV-P1-481): the job it created, nothing written again.
      const earlier = input.requestId ? await store.jobForRequest(ctx.workspaceId, input.requestId) : null;
      const first = earlier && (await store.listVersions(ctx.workspaceId, earlier.id)).at(-1);
      if (earlier && first) return { job: earlier, rubricVersion: first };
      const competencies = rebalanceWeights(input.competencies);
      const catalogue = await publishedCatalogue(ctx);
      assertValidCompetencies(competencies, catalogue);
      const skills = input.skills ?? [];
      await checkSkills(ctx, skillLibrary, catalogue, skills, competencies, []);
      const job = await insertNewJob(ctx, input, catalogue, input.requestId);
      const rubricVersion: RubricVersion = {
        id: newId(),
        workspaceId: ctx.workspaceId,
        jobId: job.id,
        version: 1,
        status: 'draft',
        // The success statement is written on the rubric page (AIV-P1-012), before approval.
        successStatement: '',
        changeNote: null,
        createdBy: ctx.userId,
        createdAt: job.createdAt,
        approvedBy: null,
        approvedAt: null,
        submittedBy: null,
        returnNote: null,
        revision: 0,
        catalogueVersion: catalogue.version,
      };
      await store.insertVersion(rubricVersion, competencies);
      if (skills.length > 0) await store.replaceSkills(ctx.workspaceId, rubricVersion.id, skills);
      await grantOwner(ctx, job);
      const sourceFileId = await input.sourceFile?.();
      if (sourceFileId) await store.attachSourceFile(ctx.workspaceId, job.id, sourceFileId, job.createdAt);
      await audit(ctx, {
        action: 'job.created',
        subject: { type: 'job', id: job.id },
        after: {
          clientId: job.clientId,
          hiringOwnerUserId: job.hiringOwnerUserId,
          rubricVersionId: rubricVersion.id,
          rubricStatus: rubricVersion.status,
          // The skills the recruiter kept or picked (AIV-P1-696): catalogue keys only, comma-separated.
          skillKeys: skills.map((s) => s.skillKey).join(','),
        },
      });
      await auditNewDays(ctx, job);
      // The last statement before commit (AGENTS.md 3.6): the file's id only, never its name or content.
      if (sourceFileId)
        await audit(ctx, {
          action: 'job.source_file_attached',
          subject: { type: 'job', id: job.id },
          after: { fileId: sourceFileId },
        });
      return { job, rubricVersion };
    },

    /**
     * Admins (AIV-P1-056, AIV-P1-097): the job's hiring owner becomes `ownerId` (null: none). The new owner gets a grant
     * on the job and the previous one loses theirs (audited by the workspaces module), `alongside` runs next (the
     * rubric email), and `job.hiring_owner_changed` with the reason is the last write.
     */
    async changeHiringOwner(
      ctx: WorkspaceContext,
      jobId: string,
      ownerId: string | null,
      options: { reason?: string; alongside?: (changed: Job) => Promise<void> } = {},
    ): Promise<void> {
      await visibleJob(ctx, jobId, 'job.change_owner');
      // The members, then the job: a removal holds the members and then changes jobs (AIV-P2-213), so the other order
      // could leave the two waiting on each other. The job is read again, held.
      await holdMembers(ctx);
      const job = await visibleJob(ctx, jobId, 'job.change_owner', true);
      // A closed job keeps its owner (AIV-P1-725); clearing it stays open, so a member who owned one can still be removed.
      if (ownerId !== null) assertJobOpen(job);
      if (job.hiringOwnerUserId === ownerId) return;
      await storeFor(ctx.tx).setHiringOwner(ctx.workspaceId, job.id, ownerId);
      await setJobOwner(ctx, {
        jobId: job.id,
        previousOwnerId: job.hiringOwnerUserId,
        ownerId,
        ...(options.reason && { reason: options.reason }),
      });
      // Before `alongside`: its email is queued after the event, which is how the bell knows the owner was emailed.
      if (ownerId !== null) await tellGuideWaits(ctx, job.id);
      await options.alongside?.({ ...job, hiringOwnerUserId: ownerId });
      await audit(ctx, {
        action: 'job.hiring_owner_changed',
        subject: { type: 'job', id: job.id },
        ...(options.reason && { note: options.reason }),
        before: { hiringOwnerUserId: job.hiringOwnerUserId },
        after: { hiringOwnerUserId: ownerId },
      });
    },

    /**
     * The invitee of a one-job hiring-owner invitation becomes that job's hiring owner as they accept it (AIV-P1-297),
     * in the acceptance's transaction, as that new member (`job.accept_owner`: a hiring owner granted the job). A job
     * that has an owner keeps it, and a closed one gets none (false). Audited `job.hiring_owner_changed` with the inviter
     * as actor: inviting was their assignment. Only the accept flow calls it.
     */
    async assignInvitedOwner(
      ctx: WorkspaceContext,
      jobId: string,
      from: { invitationId: string; invitedBy: string },
    ): Promise<boolean> {
      const job = await visibleJob(ctx, jobId, 'job.accept_owner', true);
      // SAFETY: an owner set meanwhile, by an admin or another invitation, is never replaced.
      // Nor is one set on a closed job (AIV-P1-725); accepting still works, and an admin assigns them once it is reopened.
      if (job.hiringOwnerUserId || job.stage === 'closed') return false;
      await storeFor(ctx.tx).setHiringOwner(ctx.workspaceId, job.id, ctx.userId);
      await tellGuideWaits(ctx, job.id);
      await audit(
        { ...ctx, userId: from.invitedBy },
        {
          action: 'job.hiring_owner_changed',
          subject: { type: 'job', id: job.id },
          note: 'Accepted the hiring-owner invitation',
          before: { hiringOwnerUserId: null },
          after: { hiringOwnerUserId: ctx.userId, invitationId: from.invitationId },
        },
      );
      return true;
    },

    /**
     * Moves the job to `stage` (AIV-P1-067); past "defining rubric" only with an approved rubric. Audited. A closed job
     * is refused (AIV-P1-766): `reopenJob` is the only way back, so no reopening skips `JobReopened.v1`.
     */
    async changeStage(ctx: WorkspaceContext, jobId: string, stage: JobStage): Promise<void> {
      const job = await visibleJob(ctx, jobId, 'job.change_stage', true);
      if (job.stage === stage) return;
      assertJobOpen(job);
      const store = storeFor(ctx.tx);
      if (stage !== 'defining_rubric' && !(await store.approvedVersion(ctx.workspaceId, job.id)))
        throw new JobError('stage_needs_rubric');
      await store.setStage(ctx.workspaceId, job.id, stage, now());
      await audit(ctx, {
        action: 'job.stage_changed',
        subject: { type: 'job', id: job.id },
        before: { stage: job.stage },
        after: { stage },
      });
    },

    /**
     * Closes the job (AIV-P1-206), keeping the stage it closes from for reopening; a published job leaves the candidate
     * site in the same transaction. No candidate is moved or contacted. Closing a closed job writes nothing.
     */
    async closeJob(
      ctx: WorkspaceContext,
      jobId: string,
      reason: string,
      alongside?: () => Promise<void>,
    ): Promise<void> {
      // The job's row first (AIV-P1-517): a send holding it (`holdOpen`) finishes before, or waits and sees it closed.
      const job = await visibleJob(ctx, jobId, 'job.change_stage', true);
      const note = validReason(reason);
      if (job.stage === 'closed') return;
      await alongside?.();
      await storeFor(ctx.tx).setStage(ctx.workspaceId, job.id, 'closed', now(), job.stage);
      if (job.published) await takeDown(ctx, job);
      await audit(ctx, {
        action: 'job.closed',
        subject: { type: 'job', id: job.id },
        note,
        before: { stage: job.stage },
        after: { stage: 'closed' },
      });
    },

    /**
     * Holds the job until commit and refuses a closed one (AIV-P1-517): read `FOR SHARE`, so a close waits for this
     * transaction, or this one waits for the close and then sees it closed. `job.view`. Throws `JobClosedError`.
     */
    async holdOpen(ctx: WorkspaceContext, jobId: string): Promise<void> {
      assertJobOpen(await visibleJob(ctx, jobId, 'job.view', 'share'));
    },

    /**
     * Returns a closed job to the stage it was closed from (AIV-P1-206), with the day applications close (AIV-P1-725):
     * null is no limit, left out keeps the job's, and a past day is refused. Its applicants are then mapped with the
     * evidence recorded while it was closed (AIV-P1-747). Reopening an open job writes nothing.
     */
    async reopenJob(
      ctx: WorkspaceContext,
      jobId: string,
      reason: string,
      applicationsCloseOn?: string | null,
    ): Promise<void> {
      const job = await visibleJob(ctx, jobId, 'job.change_stage', true);
      const note = validReason(reason);
      if (job.stage !== 'closed') return;
      const at = now();
      if (applicationsCloseOn && applicationsCloseOn < dayIn(at, APPLICATIONS_TIME_ZONE))
        throw new JobError('application_close_past');
      const days = changedDays(job, { applicationsCloseOn });
      // A job closed through changeStage has no stage kept; it starts again from its rubric.
      const stage = job.stageBeforeClose ?? 'defining_rubric';
      const store = storeFor(ctx.tx);
      await store.setStage(ctx.workspaceId, job.id, stage, at);
      const { title, description, location } = job;
      if (days) await store.setDetails(ctx.workspaceId, job.id, { title, description, location, ...days });
      // Listed again if it has an approved guide and is not hidden (AIV-P1-668).
      const approved = await store.approvedVersion(ctx.workspaceId, job.id);
      if (approved) await relist(ctx, { ...job, stage, ...days }, approved.id, at);
      await publishReopened(ctx, { jobId: job.id, occurredAt: at });
      await audit(ctx, {
        action: 'job.reopened',
        subject: { type: 'job', id: job.id },
        note,
        before: { stage: 'closed', applicationsCloseOn: job.applicationsCloseOn },
        after: { stage, applicationsCloseOn: (days ?? job).applicationsCloseOn },
      });
    },

    /**
     * Corrects the job's title, description and location (AIV-P1-207). Never touches the rubric: no new version, no
     * approval request, no re-draft, no re-score. A published job's listing is rewritten in the same transaction, so
     * candidates see the change. An unchanged submit writes nothing. Audited with the changed fields' names only.
     */
    async updateJobDetails(ctx: WorkspaceContext, jobId: string, input: JobDetails): Promise<void> {
      // The role first (AIV-P1-556): a hiring owner or interviewer is refused (403) for any job, also one outside their
      // grants, which the job-scoped read below would otherwise report as not found.
      await authorize(ctx, 'job.edit_details', JOBS_IN_REACH);
      const job = await visibleJob(ctx, jobId, 'job.edit_details', true);
      assertJobOpen(job);
      const title = input.title.trim();
      if (!title) throw new JobError('title');
      const days = changedDays(job, input);
      const next = {
        title,
        description: input.description.trim(),
        location: input.location?.trim() || null,
        ...(input.nextDeadline !== undefined && { nextDeadline: validDeadline(input.nextDeadline) }),
        ...(input.seniority !== undefined && { seniority: validSeniority(input.seniority) }),
        ...(input.team !== undefined && { team: input.team?.trim() || null }),
        ...(input.facts !== undefined && { facts: validFacts(input.facts) }),
        // Checked against WORK_PATTERNS by the job table's constraint.
        ...(input.workPattern !== undefined && { workPattern: input.workPattern }),
        ...days,
      };
      const changed = changedDetails(job, next);
      if (changed.length === 0 && !days) return;
      const store = storeFor(ctx.tx);
      await store.setDetails(ctx.workspaceId, job.id, next);
      const approved = job.published && (await store.approvedVersion(ctx.workspaceId, job.id));
      if (approved && job.publicDescriptor && job.publishedAt)
        await writePublicJob(ctx, { ...job, ...next }, approved.id, job.publicDescriptor, job.publishedAt);
      // The changed fields' names only ("title,location"), never their text.
      if (changed.length > 0)
        await audit(ctx, {
          action: 'job.details_updated',
          subject: { type: 'job', id: job.id },
          after: { changed: changed.join(',') },
        });
      // Only the public applications follow the days: the job's stage and its applications stay as they are.
      if (days) await auditDays(ctx, job, days);
    },

    /** Null when the job does not exist or the context's job scope does not reach it. */
    async getJob(ctx: WorkspaceContext, jobId: string): Promise<Job | null> {
      const job = await storeFor(ctx.tx).getJob(ctx.workspaceId, jobId);
      if (!job) return null;
      await authorize(ctx, 'job.view', resourceOf(job));
      return shownTo(ctx, job);
    },

    async jobsFor(ctx: WorkspaceContext, action: Action, jobIds: readonly string[]): Promise<Map<string, JobAccess>> {
      const visible = await storeFor(ctx.tx).jobAccess(ctx.workspaceId, jobIds);
      // shortcut: one grants read per job for a job-scoped member; pass the grants in if one is granted dozens of jobs.
      for (const job of visible) await authorize(ctx, action, job);
      return new Map(visible.map((job) => [job.jobId, job]));
    },

    async listApprovedRubrics(
      ctx: WorkspaceContext,
      jobIds: readonly string[],
    ): Promise<Map<string, ApprovedRubricNames>> {
      await authorize(ctx, 'job.list');
      return new Map((await storeFor(ctx.tx).approvedRubrics(ctx.workspaceId, jobIds)).map((r) => [r.jobId, r]));
    },

    async listMustHaveTerms(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, MustHaveNames[]>> {
      await authorize(ctx, 'job.list');
      return termsOf(ctx, jobIds, 'mandatory');
    },

    async listCompetencyTerms(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, MustHaveNames[]>> {
      await authorize(ctx, 'job.list');
      return termsOf(ctx, jobIds);
    },

    // shortcut: no paging; the jobs list screen (AIV-P1-007) adds it.
    async listJobs(ctx: WorkspaceContext): Promise<Job[]> {
      await authorize(ctx, 'job.list');
      return (await storeFor(ctx.tx).listJobs(ctx.workspaceId)).map((job) => shownTo(ctx, job));
    },

    /** The Jobs list: every visible job with its rubric state and next action (AIV-P1-006). */
    async listJobsForDesk(ctx: WorkspaceContext): Promise<DeskJob[]> {
      await authorize(ctx, 'job.list');
      const store = storeFor(ctx.tx);
      const list = await store.listJobs(ctx.workspaceId);
      const states = new Map((await store.rubricStates(ctx.workspaceId)).map((s) => [s.jobId, s]));
      return list.map((job) => {
        const state = states.get(job.id);
        const rubric = { approved: state?.approved ?? false, latest: state?.latest ?? null };
        // shortcut: coverage comes from assessment, open evidence requests from evidence requests (AIV-P1-037) and pack
        // readiness from the pack page with decisions (AIV-P2-011, #125); until then not yet available. The assessed count is composed in apps/web.
        return {
          ...shownTo(ctx, job),
          rubric,
          coveragePercent: null,
          nextAction: nextAction(rubric, { packReady: null, openEvidenceRequests: null }),
        };
      });
    },

    /** Every job page's header (AIV-P1-011); null as `getJob`. */
    async getJobHeader(ctx: WorkspaceContext, jobId: string): Promise<JobHeader | null> {
      const store = storeFor(ctx.tx);
      const job = await store.getJob(ctx.workspaceId, jobId);
      if (!job) return null;
      await authorize(ctx, 'job.view', resourceOf(job));
      const approved = await store.approvedVersion(ctx.workspaceId, jobId);
      const latest = await store.latestVersion(ctx.workspaceId, jobId);
      const publicSlug = job.published ? await store.publicSlug(ctx.workspaceId, jobId) : null;
      // shortcut: interviews (AIV-P2-001) and decision packs (AIV-P2-011, #125) report nothing yet, so the header shows
      // them as not started.
      return { job: shownTo(ctx, job), approved, latest, publicSlug };
    },

    /** The rubric page (AIV-P1-012): every version with its competencies, newest first; null as `getJob`. */
    async listRubricVersions(ctx: WorkspaceContext, jobId: string): Promise<Rubric[] | null> {
      const store = storeFor(ctx.tx);
      const job = await store.getJob(ctx.workspaceId, jobId);
      if (!job) return null;
      await authorize(ctx, 'job.view', resourceOf(job));
      // shortcut: one competency read per version; a job has a handful of versions. Join them if that grows.
      const versions = await store.listVersions(ctx.workspaceId, jobId);
      return Promise.all(
        versions.map(async (v) => ({ ...v, competencies: await store.competencies(ctx.workspaceId, v.id) })),
      );
    },

    /** What assessment reads: the job's approved version, never a draft; null when none is approved yet. */
    async getApprovedRubric(ctx: WorkspaceContext, jobId: string): Promise<Rubric | null> {
      const store = storeFor(ctx.tx);
      const job = await store.getJob(ctx.workspaceId, jobId);
      if (!job) return null;
      await authorize(ctx, 'job.view', resourceOf(job));
      const version = await store.approvedVersion(ctx.workspaceId, jobId);
      return version && { ...version, competencies: await store.competencies(ctx.workspaceId, version.id) };
    },

    /**
     * The code anchors of a rubric version's competencies (AIV-P1-190), from the catalogue version it was seeded from,
     * so a later catalogue never changes them; competencies without anchors are left out. `not_found` when the version
     * or its job is not visible (another workspace, or a job outside the member's scope).
     */
    async codeAnchorsFor(ctx: WorkspaceContext, rubricVersionId: string): Promise<CompetencyCodeAnchors[]> {
      const store = storeFor(ctx.tx);
      const version = await store.getVersion(ctx.workspaceId, rubricVersionId);
      if (!version) throw new JobError('not_found');
      const job = await visibleJob(ctx, version.jobId, 'job.view');
      if (version.catalogueVersion === null) return [];
      const jobType = (await publishedCatalogue(ctx, version.catalogueVersion)).jobTypes.find(
        (t) => t.key === job.jobType,
      );
      return (await store.competencyNames(ctx.workspaceId, version.id)).flatMap((c) => {
        const anchors = codeAnchorsOf(jobType, c.name);
        return anchors ? [{ competencyId: c.id, name: c.name, anchors }] : [];
      });
    },

    /**
     * What the catalogue says about each competency of a rubric version (AIV-P1-557): level descriptions, indicators and
     * code anchors from the catalogue version it was seeded from; competencies with none are left out. Guidance a
     * reviewer reads, never a score input. `not_found` as `codeAnchorsFor`.
     */
    async competencyGuidesFor(
      ctx: WorkspaceContext,
      rubricVersionId: string,
    ): Promise<{ competencyId: string; name: string; guide: CompetencyGuide }[]> {
      const store = storeFor(ctx.tx);
      const version = await store.getVersion(ctx.workspaceId, rubricVersionId);
      if (!version) throw new JobError('not_found');
      const job = await visibleJob(ctx, version.jobId, 'job.view');
      if (version.catalogueVersion === null) return [];
      const catalogues = new Map<number, CatalogueVersion>();
      const guides = [];
      for (const c of await store.competencyNames(ctx.workspaceId, version.id)) {
        const at = c.packVersion ?? version.catalogueVersion;
        const catalogue = catalogues.get(at) ?? (await publishedCatalogue(ctx, at));
        catalogues.set(at, catalogue);
        const guide = competencyGuide(catalogue, job.jobType, c.packKey, c.name);
        if (guide) guides.push({ competencyId: c.id, name: c.name, guide });
      }
      return guides;
    },

    /**
     * Saves the job's rubric: edits the version not yet approved in place (back to draft), or, when the latest is
     * approved or there is none, starts the next version. The approved version stays in force meanwhile.
     */
    async saveRubric(ctx: WorkspaceContext, jobId: string, input: SaveRubricInput): Promise<RubricVersion> {
      // Locks the job row, so two saves cannot both take the same next version number.
      const job = await visibleJob(ctx, jobId, 'rubric.edit', true);
      assertJobOpen(job);
      const store = storeFor(ctx.tx);
      const latest = await store.latestVersion(ctx.workspaceId, job.id);
      // A competency from a pack retired since keeps it; a retired pack starts no new one.
      const kept = latest ? await store.competencies(ctx.workspaceId, latest.id) : [];
      const catalogue = await publishedCatalogue(ctx);
      assertValidCompetencies(input.competencies, catalogue, kept);
      const keptSkills = latest ? (await store.skills(ctx.workspaceId, latest.id)).map(withoutSnapshot) : [];
      const skills = input.skills ?? keptSkills;
      // Checked on every save, also when carried over: a competency a skill sits under cannot be removed from under it.
      await checkSkills(ctx, skillLibrary, catalogue, skills, input.competencies, keptSkills);
      // One open version per job (rubric_version_one_open_idx): editing resumes it.
      const open = latest && editsInPlace(latest) ? latest : null;
      const approved = await store.approvedVersion(ctx.workspaceId, job.id);
      // Optimistic concurrency: the job row lock orders saves, and an editor's copy must still be the latest.
      const expected = open ?? approved;
      if (input.base && (expected?.id !== input.base.versionId || expected.revision !== input.base.revision))
        throw new JobError('stale');
      const approvedSkills = approved ? (await store.skills(ctx.workspaceId, approved.id)).map(withoutSnapshot) : [];
      const skillsNote = approved && !sameRequirements(approvedSkills, skills) ? 'Skill requirements changed.' : null;
      const content = {
        successStatement: input.successStatement.trim(),
        changeNote:
          input.changeNote?.trim() ||
          [
            approved && describeChanges(await store.competencies(ctx.workspaceId, approved.id), input.competencies),
            skillsNote,
          ]
            .filter(Boolean)
            .join(' ') ||
          null,
        status: 'draft' as const,
      };
      // Audited, with the status it had: saving a version awaiting approval takes it back to draft (AIV-P1-013).
      const saved = async (version: RubricVersion) => {
        await audit(ctx, {
          action: 'rubric.saved',
          subject: { type: 'rubric_version', id: version.id },
          before: { status: open?.status ?? null, revision: open?.revision ?? null },
          after: {
            status: version.status,
            jobId: job.id,
            version: version.version,
            revision: version.revision,
            // Audited with the rest: which skills are required changes only through a save (AIV-P1-560).
            skillRequirements: skills.length,
            skillsChanged: !sameRequirements(keptSkills, skills),
          },
        });
        return version;
      };
      if (open) {
        // Re-seeded: its competencies were just checked against this catalogue version.
        const version = { ...open, ...content, revision: open.revision + 1, catalogueVersion: catalogue.version };
        await store.replaceDraft(version, input.competencies);
        if (input.skills) await store.replaceSkills(ctx.workspaceId, version.id, skills);
        return saved(version);
      }
      const version: RubricVersion = {
        id: newId(),
        workspaceId: ctx.workspaceId,
        jobId: job.id,
        version: (latest?.version ?? 0) + 1,
        ...content,
        createdBy: ctx.userId,
        createdAt: now(),
        approvedBy: null,
        approvedAt: null,
        submittedBy: null,
        returnNote: null,
        revision: 0,
        catalogueVersion: catalogue.version,
      };
      await store.insertVersion(version, input.competencies);
      if (skills.length > 0) await store.replaceSkills(ctx.workspaceId, version.id, skills);
      return saved(version);
    },

    /**
     * Sends a draft for the hiring owner's approval (AIV-P1-013). The approved version stays in force, so assessment
     * and ranking do not change until this one is approved. Records who sent it, whom the decision is reported to
     * (AIV-P1-014), and clears a previous return note. Audited.
     */
    async submitRubric(
      ctx: WorkspaceContext,
      versionId: string,
      alongside?: (sent: RubricVersion) => Promise<void>,
    ): Promise<RubricVersion> {
      const store = storeFor(ctx.tx);
      const found = await store.getVersion(ctx.workspaceId, versionId);
      if (!found) throw new JobError('not_found');
      assertJobOpen(await visibleJob(ctx, found.jobId, 'rubric.edit', true));
      const version = await store.getVersion(ctx.workspaceId, versionId);
      if (!version) throw new JobError('not_found');
      assertTransition(version.status, 'awaiting_approval');
      await store.setStatus(ctx.workspaceId, versionId, 'awaiting_approval', {
        submittedBy: ctx.userId,
        submittedAt: now(),
        returnNote: null,
      });
      const sent: RubricVersion = {
        ...version,
        status: 'awaiting_approval',
        submittedBy: ctx.userId,
        returnNote: null,
      };
      await publishRubricSubmitted(ctx, { jobId: version.jobId, rubricVersionId: versionId, occurredAt: now() });
      await alongside?.(sent);
      await audit(ctx, {
        action: 'rubric.submitted',
        subject: { type: 'rubric_version', id: versionId },
        before: { status: version.status },
        after: { status: 'awaiting_approval', jobId: version.jobId, version: version.version },
      });
      return sent;
    },

    /**
     * An admin or recruiter approves the job's open version (draft, returned or awaiting approval), or the job's hiring
     * owner the version sent to them (AIV-P1-014, ADR-014); `actingAs` records which. The previously approved version becomes superseded and RubricApproved.v1 is written to the outbox,
     * which starts assessment, in this transaction. `revision` is the copy the approver read; an older copy throws
     * `JobError('stale')`. `reason` is required (AIV-P1-165, AIV-P2-132), kept as the audit note. `ApproveOptions` says
     * what else the approver confirmed.
     */
    async approveRubric(
      ctx: WorkspaceContext,
      versionId: string,
      reason: string,
      { revision, alongside, keepOffJobsPage, evidenceShown }: ApproveOptions = {},
    ): Promise<void> {
      // Authorised first: a refused caller gets 403, never a reason error.
      const { job: found, version, actingAs } = await decidable(ctx, versionId, 'approved', revision);
      // Hiding is a publishing choice, so a hiring owner, who may approve, cannot make it.
      if (keepOffJobsPage) await authorize(ctx, 'job.publish', resourceOf(found));
      const approvalReason = validApprovalReason(reason);
      const store = storeFor(ctx.tx);
      const hiding = keepOffJobsPage && !found.hiddenFromCandidates;
      if (hiding) await hide(ctx, found);
      const job = hiding ? { ...found, hiddenFromCandidates: true } : found;
      // SAFETY: a client's job keeps the general sentence (owner, 31 Dec 2026), as `toPublicListing` does too: its approver
      // confirmed no wording for candidates, so none is kept as theirs.
      if (evidenceShown && !job.clientId) await store.showEvidenceToCandidates(ctx.workspaceId, versionId);
      const previous = await store.approvedVersion(ctx.workspaceId, job.id);
      // The skills pinned as they are today, while the version is still open: an approved one is frozen (AIV-P1-560).
      const pinned = await snapshotSkills(
        ctx,
        store,
        skillLibrary,
        await publishedCatalogue(ctx, version.catalogueVersion ?? undefined),
        version,
      );
      // Superseded first: the partial unique index allows one approved version per job at any moment.
      if (previous) await store.setStatus(ctx.workspaceId, previous.id, 'superseded');
      const at = now();
      await store.setStatus(ctx.workspaceId, versionId, 'approved', {
        approvedBy: ctx.userId,
        approvedAt: at,
        ...(pinned && { libraryRevision: pinned.libraryRevision }),
      });
      // A published job's listing follows the approved version at once; a draft never reaches it.
      if (job.published && job.publicDescriptor && job.publishedAt)
        await writePublicJob(ctx, job, versionId, job.publicDescriptor, job.publishedAt);
      await publishRubricApproved(ctx, {
        jobId: job.id,
        rubricVersionId: versionId,
        supersededVersionId: previous?.id ?? null,
        occurredAt: at,
      });
      await alongside?.();
      const listing = await relist(ctx, job, versionId, at);
      if (hiding) await auditHidden(ctx, job.id);
      await audit(ctx, {
        action: 'rubric.approved',
        subject: { type: 'rubric_version', id: versionId },
        note: approvalReason,
        before: { status: version.status, approvedVersionId: previous?.id ?? null },
        after: {
          // The workspace's or the job's own text names the client, so the job was left off the candidate site.
          ...(listing === 'names_client' && { listing: 'not_listed_names_client' }),
          status: 'approved',
          jobId: job.id,
          version: version.version,
          actingAs,
          ...(pinned && {
            skillRequirements: pinned.count,
            catalogueVersion: pinned.catalogueVersion,
            libraryRevision: pinned.libraryRevision,
            skillSnapshot: pinned.summary,
          }),
        },
      });
    },

    /**
     * The skills of each version of the job (AIV-P1-560), newest first: an approved or superseded version shows the
     * snapshot taken when it was approved, never today's master data; an open one shows the library's. `job.view`.
     */
    async listRubricSkills(ctx: WorkspaceContext, jobId: string): Promise<RubricVersionSkills[] | null> {
      const store = storeFor(ctx.tx);
      const job = await store.getJob(ctx.workspaceId, jobId);
      if (!job) return null;
      await authorize(ctx, 'job.view', resourceOf(job));
      const versions = await store.listVersions(ctx.workspaceId, jobId);
      const latest = await publishedCatalogue(ctx);
      return Promise.all(versions.map((v) => viewSkills(ctx, store, skillLibrary, latest, v)));
    },

    /**
     * What "Upgrade to version N" would change for the approved rubric's skills (AIV-P1-560): renamed, deprecated or
     * archived, level text changed, and newly linked skills. Null when it has no skills or is on the newest version.
     * Writes nothing. `rubric.edit`.
     */
    async previewSkillUpgrade(ctx: WorkspaceContext, jobId: string): Promise<SkillUpgradePreview | null> {
      const job = await visibleJob(ctx, jobId, 'rubric.edit');
      const store = storeFor(ctx.tx);
      const approved = await store.approvedVersion(ctx.workspaceId, job.id);
      if (!approved) return null;
      return skillUpgradePreview(
        ctx,
        store,
        skillLibrary,
        (version) => publishedCatalogue(ctx, version),
        await publishedCatalogue(ctx),
        approved,
        await store.competencies(ctx.workspaceId, approved.id),
      );
    },

    /**
     * Confirms the upgrade with the person's reason (AIV-P1-560): a new draft version holding the approved one's
     * competencies and skills on the newest catalogue version, which needs its own approval; the approved version stays
     * in force. `JobError('skill_upgrade')` when there is nothing to upgrade to or a version is already open
     * (`skill_upgrade_open`). Audited `rubric.skills_upgraded` with the reason, last.
     */
    async confirmSkillUpgrade(
      ctx: WorkspaceContext,
      jobId: string,
      toVersion: number,
      reason: string,
    ): Promise<RubricVersion> {
      const job = await visibleJob(ctx, jobId, 'rubric.edit', true);
      assertJobOpen(job);
      const note = validReason(reason);
      const store = storeFor(ctx.tx);
      const approved = await store.approvedVersion(ctx.workspaceId, job.id);
      const latestVersion = await store.latestVersion(ctx.workspaceId, job.id);
      if (!approved) throw new JobError('skill_upgrade');
      if (latestVersion && editsInPlace(latestVersion)) throw new JobError('skill_upgrade_open');
      const catalogue = await publishedCatalogue(ctx);
      // The person confirms the preview they read (AGENTS.md 1.5): a newer catalogue version since is a new preview.
      if (catalogue.version !== toVersion) throw new JobError('skill_upgrade_stale');
      const competencies = await store.competencies(ctx.workspaceId, approved.id);
      const preview = await skillUpgradePreview(
        ctx,
        store,
        skillLibrary,
        (v) => publishedCatalogue(ctx, v),
        catalogue,
        approved,
        competencies,
      );
      if (!preview) throw new JobError('skill_upgrade');
      const version: RubricVersion = {
        id: newId(),
        workspaceId: ctx.workspaceId,
        jobId: job.id,
        version: (latestVersion?.version ?? approved.version) + 1,
        status: 'draft',
        successStatement: approved.successStatement,
        changeNote: `Skills moved to catalogue version ${preview.toVersion}.`,
        createdBy: ctx.userId,
        createdAt: now(),
        approvedBy: null,
        approvedAt: null,
        submittedBy: null,
        returnNote: null,
        revision: 0,
        catalogueVersion: catalogue.version,
      };
      await store.insertVersion(version, competencies);
      await store.replaceSkills(
        ctx.workspaceId,
        version.id,
        (await store.skills(ctx.workspaceId, approved.id)).map(withoutSnapshot),
      );
      await audit(ctx, {
        action: 'rubric.skills_upgraded',
        subject: { type: 'rubric_version', id: version.id },
        note,
        before: { status: null, revision: null },
        after: {
          status: 'draft',
          jobId: job.id,
          version: version.version,
          revision: 0,
          skillUpgradeFrom: preview.fromVersion,
          skillUpgradeTo: preview.toVersion,
          skillChanges: preview.changes.length,
        },
      });
      return version;
    },

    /**
     * The job's hiring owner returns the version sent to them with a note (AIV-P1-014, ADR-014); a recruiter edits
     * their own version instead. The approved version stays in force. `revision` as `approveRubric`. Audited with the note.
     */
    async returnRubric(
      ctx: WorkspaceContext,
      versionId: string,
      note: string,
      revision?: number,
      alongside?: () => Promise<void>,
    ): Promise<void> {
      // Authorised first: a refused caller gets 403, never a note error.
      const { job, version, actingAs } = await decidable(ctx, versionId, 'returned', revision);
      const returnNote = validReturnNote(note);
      await storeFor(ctx.tx).setStatus(ctx.workspaceId, versionId, 'returned', { returnNote });
      await alongside?.();
      await audit(ctx, {
        action: 'rubric.returned',
        subject: { type: 'rubric_version', id: versionId },
        before: { status: version.status },
        note: returnNote,
        after: { status: 'returned', jobId: job.id, version: version.version, actingAs },
      });
    },

    /** The recruiter's desk (AIV-P1-014): versions awaiting their hiring owner, and those approved in the past week. */
    async listRubricApprovals(ctx: WorkspaceContext): Promise<RubricApproval[]> {
      await authorize(ctx, 'job.list');
      const since = new Date(now().getTime() - DONE_ON_DESK_MS);
      const rows = await storeFor(ctx.tx).rubricApprovals(ctx.workspaceId, since);
      // Done only when the hiring owner approved it: one a recruiter approved, sent or not, never waited on them
      // (ADR-014), so it never says "Waiting for {owner}".
      return rows.flatMap(({ status, approvedBy, ...row }) =>
        status === 'awaiting_approval' || (status === 'approved' && approvedBy === row.hiringOwnerUserId)
          ? [{ ...row, status }]
          : [],
      );
    },

    async listRubricsToApprove(ctx: WorkspaceContext): Promise<RubricToApprove[]> {
      // Only admins and recruiters approve a draft (ADR-014); anyone else has nothing waiting for them here.
      if (!recruits(ctx.role)) return [];
      // The read is narrowed to a recruiter's jobs; those they only look at have nothing for them to approve.
      await authorize(ctx, 'rubric.edit', JOBS_IN_REACH);
      const open = await storeFor(ctx.tx).openRubrics(ctx.workspaceId);
      return open.filter((r) => !ctx.reach?.lookJobIds.includes(r.jobId));
    },

    /**
     * What candidates would see, for the publish preview: the job with its approved rubric's competencies, through the
     * allow-list. Null when no version is approved yet. `job.publish`, since only those who can publish preview it.
     */
    async getPublicListing(ctx: WorkspaceContext, jobId: string): Promise<PublicListing | null> {
      const job = await visibleJob(ctx, jobId, 'job.publish');
      const store = storeFor(ctx.tx);
      const version = await store.approvedVersion(ctx.workspaceId, job.id);
      return version && toPublicListing(job, await store.competencies(ctx.workspaceId, version.id));
    },

    /** Lists the job on the candidate site. Needs an approved rubric. Publishing again updates the descriptor. Audited. */
    async publishJob(ctx: WorkspaceContext, jobId: string, input: PublishJobInput): Promise<void> {
      // Locks the job row, so a concurrent approval or unpublish runs before or after, never between.
      const job = await visibleJob(ctx, jobId, 'job.publish', true);
      // A closed job is not listed again until it is reopened (AIV-P1-478).
      assertJobOpen(job);
      const publicDescriptor = validPublicDescriptor(input.publicDescriptor);
      // The descriptor is shown to anyone, so it must not name the client (AGENTS.md 1.9). Read by the job, not from
      // the caller's client list: a recruiter in a group lists only their groups' clients (AIV-P2-215).
      // shortcut: catches the literal name only, ignoring case (not "FalconPay" or an Arabic form); upgrade when clients
      // get aliases or Arabic names.
      const client = job.clientId && (await clientName(ctx, resourceOf(job)));
      if (client && publicDescriptor.toLowerCase().includes(client.trim().toLowerCase()))
        throw new JobError('public_descriptor');
      const store = storeFor(ctx.tx);
      const approved = await store.approvedVersion(ctx.workspaceId, job.id);
      if (!approved) throw new JobError('rubric_not_approved');
      const publishedAt = now();
      // Checked against CONTRACTS and WORK_PATTERNS by the job table's constraints. Left out (the web preview has no
      // such fields yet, #1271), the job keeps what it had; null clears it.
      const stated = {
        contract: input.contract === undefined ? job.contract : input.contract,
        workPattern: input.workPattern === undefined ? job.workPattern : input.workPattern,
      };
      const days = changedDays(job, input);
      const { applicationsCloseOn } = days ?? job;
      if (applicationsCloseOn !== null && applicationsCloseOn < dayIn(publishedAt, APPLICATIONS_TIME_ZONE))
        throw new JobError('application_close_past');
      await store.setPublication(ctx.workspaceId, job.id, {
        published: true,
        publicDescriptor,
        publishedAt,
        ...stated,
        ...days,
      });
      // A recruiter's publish shows a hidden job again (until the publish flow goes, AIV-P1-669).
      await store.setHidden(ctx.workspaceId, job.id, false);
      await writePublicJob(
        ctx,
        { ...job, ...stated, ...days, hiddenFromCandidates: false },
        approved.id,
        publicDescriptor,
        publishedAt,
      );
      await publishListingChange(ctx, { listed: true, jobId: job.id, occurredAt: publishedAt });
      await audit(ctx, {
        action: 'job.published',
        subject: { type: 'job', id: job.id },
        before: {
          published: job.published,
          publicDescriptor: job.publicDescriptor,
          contract: job.contract,
          workPattern: job.workPattern,
        },
        after: { published: true, publicDescriptor, ...stated },
      });
      if (days) await auditDays(ctx, job, days);
    },

    /** Takes the job off the candidate site. Applications already received stay where they are. Audited. */
    async unpublishJob(ctx: WorkspaceContext, jobId: string): Promise<void> {
      const job = await visibleJob(ctx, jobId, 'job.publish', true);
      // Hidden first, so the audit entry is the last write; it stays off until a person shows it (AIV-P1-668).
      await storeFor(ctx.tx).setHidden(ctx.workspaceId, job.id, true);
      if (job.published) return takeDown(ctx, job);
      if (!job.hiddenFromCandidates) await auditHidden(ctx, job.id);
    },

    /**
     * Turns the reading of candidates' own code on or off for the job (AIV-P1-194). Only a person turns it on; it
     * changes no score, stage or rank. Turning it on asks the worker to read the applicants already there. Audited.
     */
    async setCodeReading(ctx: WorkspaceContext, jobId: string, on: boolean): Promise<void> {
      const job = await visibleJob(ctx, jobId, 'rubric.edit', true);
      assertJobOpen(job);
      if (Boolean(job.codeReading) === on) return;
      await storeFor(ctx.tx).setCodeReading(ctx.workspaceId, job.id, on);
      if (on) await publishCodeReadingOn(ctx, { jobId: job.id, occurredAt: now() });
      await audit(ctx, {
        action: 'job.details_updated',
        subject: { type: 'job', id: job.id },
        after: { changed: on ? 'code_reading_on' : 'code_reading_off' },
      });
    },

    /**
     * Hides the job from the candidate site (AIV-P1-668): off /jobs, the list API and the sitemap in this transaction,
     * its link and application days kept, so the page and apply form still open for anyone who has the link. Audited.
     */
    async hideJob(ctx: WorkspaceContext, jobId: string): Promise<void> {
      const job = await visibleJob(ctx, jobId, 'job.publish', true);
      if (job.hiddenFromCandidates) return;
      await hide(ctx, job);
      await auditHidden(ctx, job.id);
    },

    /** Shows a hidden job again (AIV-P1-668): listed at once when it is open and approved. Audited. */
    async showJob(ctx: WorkspaceContext, jobId: string): Promise<void> {
      const job = await visibleJob(ctx, jobId, 'job.publish', true);
      if (!job.hiddenFromCandidates) return;
      const store = storeFor(ctx.tx);
      const approved = await store.approvedVersion(ctx.workspaceId, job.id);
      // A client's job whose text now names the client stays hidden (AGENTS.md 1.9).
      if (approved && (await namesItsClient(ctx, job, approved.id, job.publicDescriptor ?? '')))
        throw new JobError('names_client');
      await store.setHidden(ctx.workspaceId, job.id, false);
      if (job.published) {
        await store.setPublicJobListed(ctx.workspaceId, job.id, true);
        await publishListingChange(ctx, { listed: true, jobId: job.id, occurredAt: now() });
      } else if (approved) {
        await relist(ctx, { ...job, hiddenFromCandidates: false }, approved.id, now());
      }
      await audit(ctx, {
        action: 'job.shown',
        subject: { type: 'job', id: job.id },
        before: { hidden: true },
        after: { hidden: false },
      });
    },

    /** The demo seed's reset (AIV-P1-065): admins; refuses unless the workspace and every job in it is synthetic. */
    async purgeSyntheticJobs(ctx: WorkspaceContext): Promise<void> {
      await authorize(ctx, 'workspace.settings');
      if (!(await isSyntheticWorkspace(ctx))) throw new JobError('not_synthetic');
      if (!(await storeFor(ctx.tx).deleteSyntheticJobs(ctx.workspaceId))) throw new JobError('not_synthetic');
    },

    /** The workspace's public listings leave (or return to) the candidate site; `tx` is withWorkspace(<it>)'s. */
    pausePublicListings(tx: Tx, workspaceId: string, paused: boolean): Promise<void> {
      return storeFor(tx).pausePublicJobs(workspaceId, paused);
    },
  };
}
