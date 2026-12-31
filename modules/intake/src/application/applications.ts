import type { Tx } from '@credalent/db';
import { UNNAMED_APPLICANT, type FindOrCreatePersonInput, type Identifier } from '@credalent/candidates';
import {
  ForbiddenError,
  JOBS_IN_REACH,
  missingJobRecord,
  type Action,
  type JobResource,
  type WorkspaceContext,
} from '@credalent/workspaces';
import { z } from 'zod';
import {
  CHOICE_REASON_MAX,
  chosenOrDecided,
  IntakeError,
  MAX_ADD_EXISTING,
  MAX_BATCH_ARRIVALS,
  MAX_INBOX_MOVE,
  NOT_YET_ASSESSED,
  REMOVABLE,
  REMOVAL_REASONS,
  type Application,
  type ApplicationSource,
  type LinkOrigin,
  type CvCheck,
  type ImportBatch,
  type Removal,
  type RemovalReason,
  type Source,
  type Stage,
  type StageActor,
  normalizeApplySource,
  placesOf,
  type PeopleFilter,
  wordingVersion,
} from '../domain/application.ts';

/** The store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type IntakeStore = {
  /** Inserts the application, or returns the one this person already has for this job (unique per person and job). */
  insertOrGetApplication(application: Application): Promise<Application>;
  insertSource(source: ApplicationSource): Promise<void>;
  /** Every file the person's applications came with, each with the job it came in on, oldest arrival first. */
  filesOfPerson(workspaceId: string, personId: string): Promise<{ fileId: string; jobId: string }[]>;
  /** Of `fileIds`, those on any application's arrival in the workspace. */
  filesOnSources(workspaceId: string, fileIds: string[]): Promise<string[]>;
  /** False, writing nothing, when a batch with this id exists already (the save's idempotency key). */
  insertBatch(batch: ImportBatch): Promise<boolean>;
  /** The people's applications on every job, oldest first. */
  listForPeople(
    workspaceId: string,
    personIds: string[],
  ): Promise<{ personId: string; jobId: string; stage: Stage; submittedToClientAt: Date | null }[]>;
  /** The source filed from the apply form with this key, or null: one form is one application (AIV-P3-008). */
  findSourceByApplyKey(workspaceId: string, applyKey: string): Promise<{ id: string } | null>;
  /** Whether any arrival of the application came from the careers page. */
  hasCareersSource(workspaceId: string, applicationId: string): Promise<boolean>;
  /** Whether any arrival of the application carries the applicant's own consent (links added later inherit it). */
  hasApplicantConsent(workspaceId: string, applicationId: string): Promise<boolean>;
  /** Whether any arrival of the application already carries this exact link (AIV-P1-469). */
  hasLink(workspaceId: string, applicationId: string, url: string): Promise<boolean>;
  /** The application's sources a member added by hand (AIV-P1-469), oldest first. */
  listAddedLinks(
    workspaceId: string,
    applicationId: string,
  ): Promise<{ sourceId: string; links: string[]; addedBy: string; addedAt: Date }[]>;
  /** The batch of any source of the application (links added later inherit it), or null when none has one. */
  batchOfApplication(workspaceId: string, applicationId: string): Promise<string | null>;
  findApplication(workspaceId: string, applicationId: string): Promise<Application | null>;
  /** The person's application for the job, or null (one per person and job). */
  findForPersonAndJob(workspaceId: string, personId: string, jobId: string): Promise<Application | null>;
  /**
   * Moves the stage only while it is still `from`, so two concurrent moves cannot both apply. Throws before writing
   * when `by` may not make the move (`assertMayMove`: only a person with a reason reaches "Not advanced").
   */
  /** Clears the hold (AIV-P2-160); false when it was not held, or is removed or withdrawn. */
  release(workspaceId: string, applicationId: string): Promise<boolean>;
  /**
   * Whether only the person's CV is read (AIV-P2-160): an application of theirs is held and no live one is released.
   * Locks their applications until commit, so a release cannot miss what the caller keeps.
   */
  personHeld(workspaceId: string, personId: string): Promise<boolean>;
  moveStage(
    workspaceId: string,
    applicationId: string,
    from: Stage,
    to: Stage,
    by: StageActor,
    /** Required to reach `removed` (AIV-P1-465): the removal stored with the stage left. */
    removal?: Removal,
  ): Promise<boolean>;
  /** An arrival with its application's person, or null when the workspace has no such source. */
  findSource(
    workspaceId: string,
    sourceId: string,
  ): Promise<{
    personId: string;
    links: string[];
    githubLogin: string | null;
    fileIds: string[];
    batchId: string | null;
    jobId: string;
    addedBy: string | null;
    consented: boolean;
  } | null>;
  /** The jobs' applications, newest first, each with the source of its first arrival. */
  listForJobs(
    workspaceId: string,
    jobIds: readonly string[],
  ): Promise<
    {
      jobId: string;
      applicationId: string;
      personId: string;
      stage: Stage;
      receivedAt: Date;
      source: Source;
      cvReceived: boolean;
      held?: boolean;
      removedBy?: string | null;
      removedAt?: Date | null;
      removalReason?: RemovalReason | null;
      removalNote?: string | null;
    }[]
  >;
  /** The jobs' applications not yet assessed (`NOT_YET_ASSESSED`), each with every arrival, oldest first. */
  listNewForJobs(
    workspaceId: string,
    jobIds: readonly string[],
  ): Promise<(Omit<NewApplication, 'displayName' | 'held'> & { jobId: string; held: boolean })[]>;
  /** The people with an application saved for later (`saved`), or who applied themselves (`applied`). */
  /** `jobIds` narrows to applications on these jobs: a recruiter in a group's (ADR-029 point 11). */
  listPersonIds(workspaceId: string, which: PeopleFilter, jobIds?: readonly string[]): Promise<string[]>;
  /** Every application of the listed people, in any job and stage, newest first. */
  listAnyJobForPeople(
    workspaceId: string,
    personIds: string[],
    jobIds?: readonly string[],
  ): Promise<PersonApplication[]>;
  /** Who is on each job, from every source, one application each; a job with nobody is absent. */
  peopleOnJobs(workspaceId: string, jobIds: readonly string[]): Promise<Map<string, Set<string>>>;
  /** How many of the job's applications arrived by each source (an application with two sources counts under both). */
  countBySource(workspaceId: string, jobId: string): Promise<Partial<Record<Source, number>>>;
  /** The job's newest confirmed batch: its CV count and the people its CVs were filed under; null with none. */
  latestBatch(workspaceId: string, jobId: string): Promise<{ cvs: number; personIds: string[] } | null>;
  hasBatch(workspaceId: string, batchId: string): Promise<boolean>;
  /** Deletes every application, source and batch of the workspace. */
  deleteAll(workspaceId: string): Promise<void>;
};

/** One application's stage move, as audited (`application.stage_changed`): to `interview` with its Round 1 interview,
 * or out of the Inbox (AIV-P1-023) with none. */
export type StageChange = {
  applicationId: string;
  /** The applicant, so a person's reason is kept where erasing them deletes it (ADR-025). */
  personId: string;
  jobId: string;
  from: Stage;
  to: Stage;
  interviewId?: string;
  reason: string;
  /** The assistant and MCP tool the change came through (AIV-P1-247), recorded as `via: connector`. */
  connector?: Connector;
  /** Why a person removed the application from its job (AIV-P1-465). */
  removalReason?: RemovalReason;
};

/**
 * The assistant ("Claude") and MCP tool a change came through (AIV-P1-247), as the jobs module records it, and how it was
 * `confirmed` (AIV-P1-548), said after the person's own reason in the entry's note.
 */
type Connector = { client: string; tool: string; confirmed: string };

/**
 * What a choice from the assistant adds (AIV-P1-247): the connector it came through, for the audit entries, and
 * `alongside`, run in the same transaction after the interviews are created and before the audit entries (scheduling
 * the chosen candidate's interview); what it throws rolls the whole choice back.
 */
export type ChooseOptions = {
  connector?: Connector;
  alongside?: (chosen: ChooseForInterviewResult['chosen']) => Promise<void>;
  /** Who `alongside` books, besides the member: held together with them before anything is written. */
  interviewerUserIds?: readonly string[];
};

/**
 * What choosing for interview calls (AIV-P1-114). Apps wire them, so intake needs neither the interviews nor the
 * assessment package; without them `chooseForInterview` throws.
 */
export type InterviewPorts = {
  /**
   * The interviews contract's `holdForBooking`, in `ctx.tx`: every round and interviewer this choice books, in one order,
   * so two choices with each other's members, or a removal at the same time, never wait on each other (AIV-P2-213).
   */
  holdForBooking(
    ctx: WorkspaceContext,
    jobId: string,
    booking: { applicationIds: readonly string[]; round: 1; interviewerUserIds: readonly string[] },
  ): Promise<void>;
  /**
   * The interviews contract's `createInterview`, in `ctx.tx`; it authorises `interview.schedule` on the job itself and
   * takes the round's competencies from the job's plan, or the candidate's evidence gaps (AIV-P2-095).
   */
  createInterview(
    ctx: WorkspaceContext,
    input: { applicationId: string; round: 1; interviewerUserId: string },
  ): Promise<{ interviewId: string }>;
};

/**
 * What removing an application from a job calls (AIV-P1-465). Apps wire them from the decisions and evidence contracts,
 * so intake needs neither package; without them `removeFromJob` throws.
 */
export type RemovalPorts = {
  /** The candidate ids in any of the job's decision packs, decided or not (the decisions contract's `listPacks`). */
  packedCandidates(ctx: WorkspaceContext, jobId: string): Promise<Set<string>>;
  /** Closes the candidate's open evidence request for the job, in `ctx.tx`; true when there was one. */
  closeOpenRequest(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<boolean>;
};

/**
 * What adding existing people to a job calls (AIV-P2-156). Apps wire it from the assessment contract, so intake needs
 * no edge to it; without it the two commands throw.
 */
export type AddExistingPorts = {
  /** Everyone who can be added to the job now (the matching contract's `listEligible`). */
  eligiblePeople(
    ctx: WorkspaceContext,
    jobId: string,
  ): Promise<{ candidateId: string; displayName: string; arrived: 'applied_directly' | 'uploaded_by_team' }[]>;
};

const previewAddExistingSchema = z.strictObject({
  jobId: z.uuid(),
  personIds: z.array(z.uuid()).min(1).max(MAX_ADD_EXISTING),
});
export type PreviewAddExistingInput = z.input<typeof previewAddExistingSchema>;
const addExistingSchema = previewAddExistingSchema.extend({
  rightToProcessConfirmed: z.literal(true),
  wordingKey: z.string(),
  /** The save's idempotency key, from the preview: a second confirm adds nobody. */
  batchId: z.uuid(),
});
export type AddExistingInput = z.input<typeof addExistingSchema>;
/** Why someone is not added: they applied themselves (invite them instead), or they can no longer be added. */
export type NotAdded = { personId: string; reason: 'applied_directly' | 'not_eligible' };
export type PreviewAddExistingResult = { addable: { personId: string; displayName: string }[]; refused: NotAdded[] };
export type AddExistingResult = { added: string[]; refused: NotAdded[] };

export type Ports = {
  existing?: AddExistingPorts;
  storeFor(tx: Tx): IntakeStore;
  /** Writes `ApplicationReceived.v1` to the outbox in `tx`, so it commits only with the source (AIV-P0-014). */
  publishApplicationReceived(tx: Tx, source: ApplicationSource): Promise<void>;
  /** Writes `ApplicationReleased.v1` to the outbox in `tx` (AIV-P2-160): the kept reads, mapping and score start. */
  publishApplicationReleased(tx: Tx, application: Application, at: Date): Promise<void>;
  /** Appends `application.released` to the audit log in `ctx.tx`. */
  auditReleased(ctx: WorkspaceContext, application: Application): Promise<void>;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** Appends `intake.batch_confirmed` to the audit log in `ctx.tx` (the audit module's `record`). */
  /** `people` is how many people the CVs were, after exact duplicates merged (AIV-P1-102). */
  auditBatchConfirmed(ctx: WorkspaceContext, batch: ImportBatch, people: number): Promise<void>;
  /** Appends `application.stage_changed` to the audit log in `ctx.tx`, with the reason as its note. */
  auditStageChanged(ctx: WorkspaceContext, change: StageChange): Promise<void>;
  /** Appends `evidence.link_added` to the audit log in `ctx.tx` (AIV-P1-469): ids and the origin, never the link. */
  auditLinkAdded(
    ctx: WorkspaceContext,
    added: { applicationId: string; jobId: string; sourceId: string; origin: LinkOrigin },
  ): Promise<void>;
  interviews?: InterviewPorts;
  removal?: RemovalPorts;
  /** The candidates contract's `findOrCreatePerson`, for an arrival on `job`. */
  findOrCreatePerson(
    ctx: WorkspaceContext,
    input: FindOrCreatePersonInput,
    job: JobResource,
  ): Promise<{ personId: string }>;
  /** The workspaces contract's `jobsInReach`: the jobs a recruiter in a group sees; null for anyone else. */
  jobsInReach?(ctx: WorkspaceContext): Promise<JobResource[] | null>;
  /**
   * The candidates composition's `displayNamesInWorkspace`: unauthorised, so only `listApplicationsForJob`, `listNewApplications` and the
   * sheet import's duplicate check (its emails, AIV-P1-172) call it, after they authorised the job or the member's own
   * import, with that job's applicants alone.
   */
  displayNames(
    tx: Tx,
    workspaceId: string,
    personIds: string[],
  ): Promise<
    { id: string; displayName: string; emails: string[]; archivedAt?: Date | null; wasArchivedAt?: Date | null }[]
  >;
  /** The candidates contract's `findPeopleByEmail` (AIV-P1-782); without it nobody is known by an address. */
  findPeopleByEmail?(
    ctx: WorkspaceContext,
    emails: readonly string[],
    job: JobResource,
  ): Promise<Map<string, { id: string; displayName: string }[]>>;
  /** The candidates contract's `findPerson`: who an identifier already belongs to, writing nothing. */
  findPerson(
    ctx: WorkspaceContext,
    identifier: Identifier,
    job: JobResource,
  ): Promise<{ id: string; displayName: string } | null>;
  /** The job's title and client, or null when the context cannot see it (the jobs contract's `getJob`). */
  jobSummary(ctx: WorkspaceContext, jobId: string): Promise<{ title: string; clientId: string | null } | null>;
  /** The workspace's client names by id, archived ones included (the workspaces contract's `listClients`). */
  clientNames(ctx: WorkspaceContext): Promise<Map<string, string>>;
  /** The job and its client, or null when the context cannot see it (the jobs contract's `getJob`, under RLS). */
  jobResource(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
  /** Of these jobs, those the context may see, each authorised for the action (the jobs contract's `jobsFor`). */
  jobsFor(ctx: WorkspaceContext, action: Action, jobIds: readonly string[]): Promise<Map<string, JobResource>>;
  /** Throws `JobClosedError` when the job is closed (the jobs contract's `assertJobOpen`, AIV-P1-478). */
  jobOpen(ctx: WorkspaceContext, jobId: string): Promise<void>;
  isSyntheticWorkspace(ctx: WorkspaceContext): Promise<boolean>;
  newId(): string;
  now(): Date;
};

/** One arrival. Its caller (an intake channel, AIV-P1-019) validates the shape with zod (AGENTS.md 3.7). */
export type ReceiveApplicationInput = {
  jobId: string;
  /** Who applied: their name and identifiers (email, phone, CV hash), as `findOrCreatePerson` takes them. */
  person: FindOrCreatePersonInput;
  source: Source;
  fileIds?: string[];
  links?: string[];
  /** The GitHub login the candidate typed, if any; evidence reads their repository links by it (AIV-P1-076). */
  githubLogin?: string;
};

/**
 * The CVs of one save of "Add applicants": added together, under one confirmation. `rightToProcessConfirmed` is the
 * recruiter's tick; the command refuses anything else (AIV-P1-104).
 */
export type ReceiveBatchInput = {
  jobId: string;
  rightToProcessConfirmed: true;
  /** The app's message key for the wording shown, e.g. `import.rightToProcess.v1`; its version is stored. */
  wordingKey: string;
  arrivals: Omit<ReceiveApplicationInput, 'jobId'>[];
  /** The save's idempotency key, from the dialog that checked it (AIV-P1-102): a second confirm adds nobody. */
  batchId?: string;
};

/** The check before adding (AIV-P1-102): the job and the hashes of the clean CVs, in the dialog's order. */
const checkBatchInputSchema = z.strictObject({
  jobId: z.uuid(),
  cvHashes: z
    .array(z.string().regex(/^[0-9a-f]{64}$/))
    .min(1)
    .max(MAX_BATCH_ARRIVALS),
});
/** One address per CV at most, each as the CV has it (lower case). */
const checkCvEmailsInputSchema = z.strictObject({
  jobId: z.uuid(),
  emails: z.array(z.string().min(3).max(320)).max(MAX_BATCH_ARRIVALS),
});
export type CheckBatchInput = z.input<typeof checkBatchInputSchema>;

/** Validated in the use case whatever the caller checked (AGENTS.md 3.7); the reason is checked after trimming. */
const chooseForInterviewInputSchema = z.strictObject({
  jobId: z.uuid(),
  applicationIds: z.array(z.uuid()).min(1).max(50),
  reason: z.string(),
});
export type ChooseForInterviewInput = z.input<typeof chooseForInterviewInputSchema>;

/** Out of the Inbox (AIV-P1-023): to full assessment, or saved for later. */
const moveFromInboxInputSchema = z.strictObject({
  applicationIds: z.array(z.uuid()).min(1).max(MAX_INBOX_MOVE),
  to: z.enum(['assessing', 'in_pool']),
});
export type MoveFromInboxInput = z.input<typeof moveFromInboxInputSchema>;
/** What moved, and what had already left the Inbox (withdrawn, or moved by someone else meanwhile). */
export type MoveFromInboxResult = {
  moved: string[];
  skipped: { applicationId: string; reason: 'withdrawn' | 'moved' }[];
};
const INBOX_MOVE_REASON = {
  assessing: 'Assess fully, from the Inbox',
  in_pool: 'Saved for later, from the Inbox',
};
const ASSESS_FULLY_REASON = 'Assess fully';

/** Off the job (AIV-P1-465): a reason from the list; "Other" needs its text, checked after trimming. */
const removeFromJobInputSchema = z.strictObject({
  applicationIds: z.array(z.uuid()).min(1).max(MAX_INBOX_MOVE),
  reason: z.enum(REMOVAL_REASONS),
  note: z.string().max(CHOICE_REASON_MAX).optional(),
});
export type RemoveFromJobInput = z.input<typeof removeFromJobInputSchema>;
/**
 * What was removed, how many open evidence requests closed with it, and what stayed: chosen for interview or decided
 * (`chosen`), in a decision pack (`pack`), or already elsewhere (`moved`).
 */
export type RemoveFromJobResult = {
  removed: string[];
  requestsClosed: number;
  skipped: { applicationId: string; reason: 'chosen' | 'pack' | 'moved' }[];
};
const restoreToJobInputSchema = z.strictObject({ applicationIds: z.array(z.uuid()).min(1).max(MAX_INBOX_MOVE) });
export type RestoreToJobInput = z.input<typeof restoreToJobInputSchema>;
/** What returned to the stage it was removed from, and what was no longer removed. */
export type RestoreToJobResult = { restored: string[]; skipped: string[] };
const RESTORED_REASON = 'restored';

/** Who was chosen, each with their new interview, and who was skipped because they were already chosen. */
export type ChooseForInterviewResult = { chosen: { applicationId: string; interviewId: string }[]; skipped: string[] };

/**
 * One application from the candidate site's apply form (AIV-P3-008). The caller (the apply server action) has checked
 * the job is published and holds the candidate's tick; `applicantConsented` states it again, so the use case refuses
 * anything else at runtime (AGENTS.md 3.7).
 */
export type ReceiveCareersApplicationInput = {
  jobId: string;
  /** The apply form's random key: sending the same form twice is one application. */
  applyKey: string;
  applicantConsented: true;
  /**
   * The applicant. The person is found or created by `email`, so it must be the one the identity provider verified for
   * the signed-in candidate (AIV-P3-016), never a typed one: that would join or reveal someone else's record.
   */
  applicant: {
    displayName: string;
    email: string;
    location?: string | null;
    synthetic: boolean;
  };
  fileIds?: string[];
  links?: string[];
  /** The tagged link the form was opened from (AIV-P3-018); anything but `linkedin` is recorded as the careers page. */
  source?: unknown;
};

export type ReceiveApplicationResult = { applicationId: string; personId: string; sourceId: string; created: boolean };

/** One row of a job's applicant list (AIV-P1-086). `displayName` is null only if the person record is gone. */
export type ApplicationListItem = {
  applicationId: string;
  /** The opaque person id: the ranked table (AIV-P1-034) joins it to the assessment ranking's `candidateId`. */
  personId: string;
  displayName: string | null;
  stage: Stage;
  receivedAt: Date;
  source: Source;
  /** True when any arrival carried a CV file, even before the worker has stored it: "CV received, reading soon". */
  cvReceived: boolean;
  /** Present only while held (AIV-P2-160): not assessed yet, only the CV is read. Never "being assessed". */
  held?: true;
  /** Present only while the person is archived (AIV-P2-140): the ranking keeps them with an "Archived" badge. */
  archivedAt?: Date;
  /** Present only while the application is removed from the job (AIV-P1-465): who, when and why. */
  removal?: Removal & { by: string };
};

/** One application of a person, in any job (AIV-P2-139). No source, no name: where they stand and when it arrived. */
export type PersonApplication = { personId: string; jobId: string; stage: Stage; receivedAt: Date };

/**
 * One application not yet assessed, for the Inbox (AIV-P1-021): every arrival oldest first, and when it was submitted
 * to a client. `displayName` is null only if the person record is gone.
 */
export type NewApplication = {
  applicationId: string;
  personId: string;
  displayName: string | null;
  submittedToClientAt: Date | null;
  /** Present only while held (AIV-P2-160). */
  held?: true;
  /** Present only when a new application ended an archive (AIV-P2-140): when it began, "Was archived on 3 Dec 2026". */
  wasArchivedAt?: Date;
  /** `cvHash`: the CV the arrival came with, compared only, never shown (AIV-P1-022). */
  arrivals: { source: Source; receivedAt: Date; cvHash: string | null }[];
};

/**
 * `candidate.create` on the job an arrival is for: the role first, then the job, which a recruiter in a group must
 * work on (ADR-029 point 11). `job_not_found` for a job the caller cannot see.
 */
export const addingTo =
  ({ authorize, jobResource }: Pick<Ports, 'authorize' | 'jobResource'>) =>
  async (ctx: WorkspaceContext, jobId: string): Promise<JobResource> => {
    if (!ctx.reach) await authorize(ctx, 'candidate.create');
    const job = await jobResource(ctx, jobId);
    if (!job) throw new IntakeError('job_not_found');
    if (ctx.reach) await authorize(ctx, 'candidate.create', job);
    return job;
  };

/** Whether choosing for interview would act on the application: still on the job, and not chosen or decided already. */
const choosable = (a: Application) => a.stage !== 'removed' && a.stage !== 'withdrawn' && !chosenOrDecided(a.stage);

export function applicationUseCases({
  storeFor,
  publishApplicationReceived,
  publishApplicationReleased,
  auditReleased,
  authorize,
  auditBatchConfirmed,
  auditStageChanged,
  auditLinkAdded,
  interviews,
  removal,
  existing,
  findOrCreatePerson,
  findPeopleByEmail,
  findPerson,
  jobsInReach,
  jobSummary,
  clientNames,
  displayNames,
  jobResource,
  jobsFor,
  jobOpen,
  isSyntheticWorkspace,
  newId,
  now,
}: Ports) {
  // SAFETY: only the jobs the context may see are read, never every job asked (AGENTS.md 1.3).
  const visibleJobs = async (ctx: WorkspaceContext, jobIds: readonly string[]) => [
    ...(await jobsFor(ctx, 'candidate.view', jobIds)).keys(),
  ];
  const peopleById = async (ctx: WorkspaceContext, rows: readonly { personId: string }[]) =>
    new Map(
      (await displayNames(ctx.tx, ctx.workspaceId, [...new Set(rows.map((r) => r.personId))])).map((p) => [p.id, p]),
    );

  /** Each job's applicants by name, newest first. The caller has authorised every job. */
  async function applicationsOf(ctx: WorkspaceContext, jobIds: readonly string[]) {
    const byJob = new Map<string, ApplicationListItem[]>(jobIds.map((id) => [id, []]));
    const rows = await storeFor(ctx.tx).listForJobs(ctx.workspaceId, jobIds);
    const people = await peopleById(ctx, rows);
    for (const { jobId, held, removedBy, removedAt, removalReason, removalNote, ...r } of rows) {
      const person = people.get(r.personId);
      // Only an archived person's or a removed application's row carries the field, so the others keep their shape.
      byJob.get(jobId)?.push({
        ...r,
        displayName: person?.displayName ?? null,
        ...(held && { held }),
        ...(person?.archivedAt && { archivedAt: person.archivedAt }),
        ...(removedBy &&
          removedAt &&
          removalReason && {
            removal: { by: removedBy, at: removedAt, reason: removalReason, note: removalNote ?? null },
          }),
      });
    }
    return byJob;
  }

  /** Each job's applications not yet assessed, by name. The caller has authorised every job. */
  async function newApplicationsOf(ctx: WorkspaceContext, jobIds: readonly string[]) {
    const byJob = new Map<string, NewApplication[]>(jobIds.map((id) => [id, []]));
    const rows = await storeFor(ctx.tx).listNewForJobs(ctx.workspaceId, jobIds);
    const people = await peopleById(ctx, rows);
    for (const { jobId, held, ...r } of rows) {
      const person = people.get(r.personId);
      // An archived person is out of the Inbox and its count until restored (AIV-P2-140).
      // SAFETY: mutation check: kept archived people in listNewApplications -> archive-restore.test.ts "Inbox" failed
      if (person?.archivedAt) continue;
      byJob.get(jobId)?.push({
        ...r,
        displayName: person?.displayName ?? null,
        ...(held && { held }),
        ...(person?.wasArchivedAt && { wasArchivedAt: person.wasArchivedAt }),
      });
    }
    return byJob;
  }

  /**
   * The applications, each authorised on its job (`application.triage`: admins and recruiters on the job). Another
   * workspace's application is not found (RLS) and an ungranted job refuses the whole command (403), before anything
   * moves.
   */
  async function applicationsToTriage(ctx: WorkspaceContext, ids: string[]): Promise<Application[]> {
    const store = storeFor(ctx.tx);
    const applications: Application[] = [];
    // Id order, the order `personHeld` locks them in (AIV-P2-160).
    for (const id of [...new Set(ids)].toSorted()) {
      const application = await store.findApplication(ctx.workspaceId, id);
      if (!application) throw missingJobRecord(ctx, new IntakeError('application_not_found'));
      applications.push(application);
    }
    // SAFETY: every job is authorised before anything moves; one ungranted job refuses the whole command (403).
    for (const jobId of new Set(applications.map((a) => a.jobId))) {
      const job = await jobResource(ctx, jobId);
      if (!job) throw new IntakeError('job_not_found');
      await authorize(ctx, 'application.triage', job);
    }
    return applications;
  }

  /**
   * Releases the held ones (AIV-P2-160) and returns them; the caller audits them last. Nothing is queued for one
   * already released, so a second call does nothing.
   */
  async function releaseHeld(ctx: WorkspaceContext, applications: readonly Application[]): Promise<Application[]> {
    const released: Application[] = [];
    // SAFETY: a closed job starts nothing for anyone held (AIV-P1-478): one refuses the whole command, writing nothing.
    // SAFETY: mutation check: dropped this check -> held-applications.test.ts "closed job" failed
    for (const jobId of new Set(applications.filter((a) => a.held).map((a) => a.jobId))) await jobOpen(ctx, jobId);
    for (const application of applications) {
      if (!application.held || !(await storeFor(ctx.tx).release(ctx.workspaceId, application.id))) continue;
      await publishApplicationReleased(ctx.tx, application, now());
      released.push(application);
    }
    return released;
  }

  /**
   * What each found person is already in (AIV-P1-102): this job, the workspace's other jobs, and their latest submission to
   * this job's client. Keyed as `people` is (a CV hash, a sheet row's email); a key with no person is someone new.
   */
  async function placesFor<K>(
    ctx: WorkspaceContext,
    job: { jobId: string; clientId: string | null },
    people: Map<K, { id: string; displayName: string } | null>,
  ): Promise<Map<K, CvCheck>> {
    const known = [...new Set([...people.values()].flatMap((p) => (p ? [p.id] : [])))];
    const applications = await storeFor(ctx.tx).listForPeople(ctx.workspaceId, known);
    const jobs = new Map<string, { title: string; clientId: string | null }>();
    for (const id of new Set(applications.map((a) => a.jobId))) {
      const summary = await jobSummary(ctx, id);
      if (summary) jobs.set(id, summary);
    }
    const clients = job.clientId && known.length > 0 ? await clientNames(ctx) : new Map<string, string>();
    const client = job.clientId && clients.get(job.clientId);
    return new Map(
      [...people].map(([key, person]): [K, CvCheck] => {
        if (!person) return [key, { personId: null, displayName: null, onJob: false, alsoIn: [], submitted: null }];
        const places = placesOf(
          job,
          applications.filter((a) => a.personId === person.id),
          jobs,
        );
        return [
          key,
          {
            personId: person.id,
            displayName: person.displayName === UNNAMED_APPLICANT ? null : person.displayName,
            onJob: places.onJob,
            ...(places.offJob && { offJob: places.offJob }),
            alsoIn: places.alsoIn,
            submitted: places.submittedAt && client ? { client, at: places.submittedAt } : null,
          },
        ];
      }),
    );
  }

  const adding = addingTo({ authorize, jobResource });

  /** The repository's own filter for a recruiter in a group, next to row-level security; undefined for anyone else. */
  const reachJobIds = async (ctx: WorkspaceContext) =>
    ctx.reach ? ((await jobsInReach?.(ctx)) ?? []).map((job) => job.jobId) : undefined;

  async function receive(
    ctx: WorkspaceContext,
    input: ReceiveApplicationInput,
    batchId: string | null,
  ): Promise<ReceiveApplicationResult> {
    // shortcut: every arrival of a batch re-runs this authorize and a getJob read (200 CVs = 200 job reads in one transaction); hoist both into receiveBatch when a batch gets slow.
    // Checked before the person is found or created, so a refused application writes nothing.
    const job = await adding(ctx, input.jobId);
    await jobOpen(ctx, input.jobId);
    const { personId } = await findOrCreatePerson(ctx, input.person, job);
    // Normalised as candidates normalises it, so two arrivals of one CV compare equal.
    const cvHash =
      input.person.identifiers
        .find((i) => i.type === 'cv_hash')
        ?.value.trim()
        .toLowerCase() ?? null;
    return file(ctx, input, personId, cvHash, batchId, null);
  }

  /** Files the arrival under the person: the application (or the one it already has) and the source, then the event. */
  async function file(
    ctx: WorkspaceContext,
    input: Pick<ReceiveApplicationInput, 'jobId' | 'source' | 'fileIds' | 'links' | 'githubLogin'>,
    personId: string,
    cvHash: string | null,
    batchId: string | null,
    careers: { applyKey: string } | null,
  ): Promise<ReceiveApplicationResult> {
    const store = storeFor(ctx.tx);
    const receivedAt = now();
    const id = newId();
    const application = await store.insertOrGetApplication({
      id,
      workspaceId: ctx.workspaceId,
      personId,
      jobId: input.jobId,
      stage: 'new',
      receivedAt,
      submittedToClientAt: null,
      // Arrivals are held (AIV-P2-160): team uploads and sheet imports (a confirmed batch) and the careers page. An
      // arrival with neither is never read by the worker (only the demo seed files one), so there is nothing to hold.
      held: batchId !== null || careers !== null,
    });
    // Only a verified person can reach an application already there; they already applied from the careers page: the
    // throw rolls back the person too.
    if (careers && application.id !== id && (await store.hasCareersSource(ctx.workspaceId, application.id)))
      throw new IntakeError('already_applied');
    const source: ApplicationSource = {
      id: newId(),
      workspaceId: ctx.workspaceId,
      applicationId: application.id,
      source: input.source,
      receivedAt,
      fileIds: input.fileIds ?? [],
      links: input.links ?? [],
      githubLogin: input.githubLogin ?? null,
      cvHash,
      batchId,
      applyKey: careers?.applyKey ?? null,
      applicantConsented: careers !== null,
    };
    await store.insertSource(source);
    // Every arrival can bring new files, so every arrival triggers ingestion.
    await publishApplicationReceived(ctx.tx, source);
    return { applicationId: application.id, personId, sourceId: source.id, created: application.id === id };
  }

  /** The people's applications to those jobs, authorised; a person with none is left to the caller to refuse. */
  async function targeted(ctx: WorkspaceContext, targets: readonly { candidateId: string; jobId: string }[]) {
    const ids: string[] = [];
    for (const { candidateId, jobId } of targets) {
      const found = await storeFor(ctx.tx).findForPersonAndJob(ctx.workspaceId, candidateId, jobId);
      if (found) ids.push(found.id);
    }
    // SAFETY: mutation check: replaced applicationsToTriage with a plain read -> held-applications.test.ts "Refused roles" failed
    return applicationsToTriage(ctx, ids);
  }

  /** Who of `personIds` can be added to the open job now, and who cannot. The preview and the confirm both ask. */
  async function sortExisting(ctx: WorkspaceContext, jobId: string, personIds: string[]) {
    if (!existing) throw new Error('Adding existing people is not wired in this app');
    // SAFETY: mutation check: removed this authorize -> applications.test.ts "refuses a job-scoped role" failed
    await adding(ctx, jobId);
    await jobOpen(ctx, jobId);
    const eligible = new Map((await existing.eligiblePeople(ctx, jobId)).map((p) => [p.candidateId, p]));
    const addable: { candidateId: string; displayName: string }[] = [];
    const refused: NotAdded[] = [];
    for (const personId of new Set(personIds)) {
      const person = eligible.get(personId);
      // SAFETY: mutation check: added everyone asked -> add-to-job.test.ts "archived since the preview" failed
      if (!person) refused.push({ personId, reason: 'not_eligible' });
      // SAFETY: mutation check: dropped this refusal -> add-to-job.test.ts "applied themselves" failed
      else if (person.arrived === 'applied_directly') refused.push({ personId, reason: 'applied_directly' });
      else addable.push(person);
    }
    return { addable, refused };
  }

  /**
   * A channel arrival (AIV-P2-167) filed under its channel's standing confirmation, recorded as a batch of one so the
   * worker reads it like any confirmed add, held as other team arrivals are (AIV-P2-160). The caller
   * (application/channels.ts) has authorised, checked the channel and the clean file, and audits.
   */
  async function fileChannelArrival(
    ctx: WorkspaceContext,
    arrival: { jobId: string; source: Source; fileId: string; sha256: string },
    confirmation: Pick<ImportBatch, 'confirmedBy' | 'confirmedAt' | 'wordingKey' | 'wordingVersion'>,
  ): Promise<ReceiveApplicationResult> {
    const batch: ImportBatch = {
      ...confirmation,
      id: newId(),
      workspaceId: ctx.workspaceId,
      jobId: arrival.jobId,
      cvs: 1,
    };
    if (!(await storeFor(ctx.tx).insertBatch(batch))) throw new IntakeError('batch_already_added');
    return receive(
      ctx,
      {
        jobId: arrival.jobId,
        source: arrival.source,
        fileIds: [arrival.fileId],
        person: {
          displayName: UNNAMED_APPLICANT,
          identifiers: [{ type: 'cv_hash', value: arrival.sha256 }],
          synthetic: await isSyntheticWorkspace(ctx),
        },
      },
      batch.id,
    );
  }

  return {
    // Not on the public contract: composition wires it into the channel use cases.
    fileChannelArrival,

    /**
     * The one release command (AIV-P2-160): admins and recruiters on each job; audited; idempotent. A person with no
     * application for the job is left to the caller's own command to refuse.
     */
    async release(
      ctx: WorkspaceContext,
      targets: readonly { candidateId: string; jobId: string }[],
    ): Promise<{ released: number }> {
      const released = await releaseHeld(ctx, await targeted(ctx, targets));
      for (const application of released) await auditReleased(ctx, application);
      return { released: released.length };
    },

    /**
     * "Assess fully" from the ranking or a profile (AIV-P2-161): `release`, and whoever is still in the Inbox moves to
     * `assessing`, as `moveFromInbox` does. One command, so every audit entry comes after every write.
     */
    async assessFully(
      ctx: WorkspaceContext,
      targets: readonly { candidateId: string; jobId: string }[],
    ): Promise<{ released: number }> {
      const store = storeFor(ctx.tx);
      const applications = await targeted(ctx, targets);
      const changes: StageChange[] = [];
      for (const application of applications) {
        const moved =
          NOT_YET_ASSESSED.includes(application.stage) &&
          (await store.moveStage(ctx.workspaceId, application.id, application.stage, 'assessing', {
            kind: 'user',
            userId: ctx.userId,
            reason: ASSESS_FULLY_REASON,
          }));
        if (!moved) continue;
        changes.push({
          applicationId: application.id,
          personId: application.personId,
          jobId: application.jobId,
          from: application.stage,
          to: 'assessing',
          reason: ASSESS_FULLY_REASON,
        });
      }
      const released = await releaseHeld(ctx, applications);
      // The last statements before commit (AGENTS.md 3.6).
      for (const change of changes) await auditStageChanged(ctx, change);
      for (const application of released) await auditReleased(ctx, application);
      return { released: released.length };
    },

    async previewAddExisting(ctx: WorkspaceContext, raw: PreviewAddExistingInput): Promise<PreviewAddExistingResult> {
      const { jobId, personIds } = previewAddExistingSchema.parse(raw);
      const { addable, refused } = await sortExisting(ctx, jobId, personIds);
      return { addable: addable.map((p) => ({ personId: p.candidateId, displayName: p.displayName })), refused };
    },

    /**
     * Adds people the team uploaded to a job (AIV-P2-156): an application each, under one confirmation, at stage
     * `assessing` and released (AIV-P2-160) because a person picked them. No file, no message.
     */
    async addExistingToJob(ctx: WorkspaceContext, raw: AddExistingInput): Promise<AddExistingResult> {
      // Checked first, at runtime too: the type is no control for a caller from the browser (AGENTS.md 3.7).
      // SAFETY: mutation check: removed this check and the literal -> add-to-job.test.ts "confirmation" failed
      if ((raw.rightToProcessConfirmed as unknown) !== true) throw new IntakeError('confirmation_required');
      const input = addExistingSchema.parse(raw);
      const version = wordingVersion(input.wordingKey);
      if (!version) throw new IntakeError('invalid_wording');
      const { addable, refused } = await sortExisting(ctx, input.jobId, input.personIds);
      const store = storeFor(ctx.tx);
      const receivedAt = now();
      const added: Application[] = [];
      for (const person of addable) {
        const id = newId();
        const application = await store.insertOrGetApplication({
          id,
          workspaceId: ctx.workspaceId,
          personId: person.candidateId,
          jobId: input.jobId,
          stage: 'assessing',
          receivedAt,
          submittedToClientAt: null,
          // Held only until `releaseHeld` below, which starts the kept reads and the mapping.
          held: true,
        });
        // Added by someone else since the eligibility read: theirs stands, with no source or event from here.
        // SAFETY: mutation check: treated an existing application as new -> add-to-job.test.ts "by the time of the insert" failed
        if (application.id !== id) refused.push({ personId: person.candidateId, reason: 'not_eligible' });
        else added.push(application);
      }
      // Asked after the inserts, which wait for a concurrent confirm of the same save: a second confirm is told so.
      if (await store.hasBatch(ctx.workspaceId, input.batchId)) throw new IntakeError('batch_already_added');
      if (added.length === 0) return { added: [], refused };
      const batch: ImportBatch = {
        id: input.batchId,
        workspaceId: ctx.workspaceId,
        jobId: input.jobId,
        confirmedBy: ctx.userId,
        confirmedAt: now(),
        wordingKey: input.wordingKey,
        wordingVersion: version,
        cvs: added.length,
      };
      if (!(await store.insertBatch(batch))) throw new IntakeError('batch_already_added');
      for (const application of added) {
        const source: ApplicationSource = {
          id: newId(),
          workspaceId: ctx.workspaceId,
          applicationId: application.id,
          source: 'recruiter',
          receivedAt,
          fileIds: [],
          links: [],
          githubLogin: null,
          cvHash: null,
          batchId: batch.id,
          applyKey: null,
          applicantConsented: false,
        };
        await store.insertSource(source);
        await publishApplicationReceived(ctx.tx, source);
      }
      const released = await releaseHeld(ctx, added);
      // The last statements before commit (AGENTS.md 3.6).
      for (const application of released) await auditReleased(ctx, application);
      await auditBatchConfirmed(ctx, batch, added.length);
      return { added: added.map((a) => a.personId), refused };
    },

    // shortcut: an arrival with no batch is stored but never read by the worker; the candidate site's own applications
    // (`receiveCareersApplication`) carry the applicant's consent instead.
    receiveApplication: (ctx: WorkspaceContext, input: ReceiveApplicationInput) => receive(ctx, input, null),

    async receiveCareersApplication(
      ctx: WorkspaceContext,
      input: ReceiveCareersApplicationInput,
    ): Promise<ReceiveApplicationResult> {
      // Checked first, at runtime too: the type is no control for a caller from the browser (AGENTS.md 3.7).
      if ((input.applicantConsented as unknown) !== true) throw new IntakeError('consent_required');
      const job = await adding(ctx, input.jobId);
      await jobOpen(ctx, input.jobId);
      // The same form sent twice: the only thing "already applied" is ever raised on besides a verified person's own earlier
      // application, so it cannot be used to ask whether an email or CV is known (AIV-P3-008).
      if (await storeFor(ctx.tx).findSourceByApplyKey(ctx.workspaceId, input.applyKey))
        throw new IntakeError('already_applied');
      const { applicant } = input;
      const { personId } = await findOrCreatePerson(
        ctx,
        {
          displayName: applicant.displayName,
          identifiers: [{ type: 'email', value: applicant.email }],
          location: applicant.location ?? null,
          synthetic: applicant.synthetic,
        },
        job,
      );
      return file(
        ctx,
        {
          jobId: input.jobId,
          source: normalizeApplySource(input.source),
          fileIds: input.fileIds ?? [],
          links: input.links ?? [],
        },
        personId,
        // No CV hash: a typed or uploaded CV is never a way to match a person (AIV-P3-008).
        null,
        null,
        { applyKey: input.applyKey },
      );
    },

    async receiveBatch(
      ctx: WorkspaceContext,
      input: ReceiveBatchInput,
    ): Promise<{ batchId: string; applications: ReceiveApplicationResult[] }> {
      // Checked first, at runtime too: the type is no control for a caller from the browser (AGENTS.md 3.7).
      if ((input.rightToProcessConfirmed as unknown) !== true) throw new IntakeError('confirmation_required');
      const version = wordingVersion(input.wordingKey);
      if (!version) throw new IntakeError('invalid_wording');
      if (input.arrivals.length > MAX_BATCH_ARRIVALS) throw new IntakeError('batch_too_large');
      await adding(ctx, input.jobId);
      await jobOpen(ctx, input.jobId);
      const batch: ImportBatch = {
        id: input.batchId ?? newId(),
        workspaceId: ctx.workspaceId,
        jobId: input.jobId,
        confirmedBy: ctx.userId,
        confirmedAt: now(),
        wordingKey: input.wordingKey,
        wordingVersion: version,
        cvs: input.arrivals.length,
      };
      if (!(await storeFor(ctx.tx).insertBatch(batch))) throw new IntakeError('batch_already_added');
      const applications = [];
      for (const arrival of input.arrivals) {
        applications.push(await receive(ctx, { ...arrival, jobId: input.jobId }, batch.id));
      }
      // The last statement before commit (AGENTS.md 3.6).
      await auditBatchConfirmed(ctx, batch, new Set(applications.map((a) => a.personId)).size);
      return { batchId: batch.id, applications };
    },

    async attachedFiles(ctx: WorkspaceContext, fileIds: string[], jobId?: string): Promise<Set<string>> {
      // A recruiter in a group names the job the files were uploaded for (ADR-029 point 11); sources carry no person
      // scope, so a file on another group's application still counts as attached.
      if (ctx.reach && jobId) await adding(ctx, jobId);
      else await authorize(ctx, 'candidate.create');
      return new Set(await storeFor(ctx.tx).filesOnSources(ctx.workspaceId, fileIds));
    },

    async checkBatch(ctx: WorkspaceContext, input: CheckBatchInput): Promise<CvCheck[]> {
      const { jobId, cvHashes } = checkBatchInputSchema.parse(input);
      const job = await adding(ctx, jobId);
      // shortcut: one findPerson (an authorize and a query) per distinct CV and one getJob per related job: a 200-CV
      // check is about 200 small queries; batch the lookup through candidates' findPeople if a check of a full save is
      // slow on Azure dev.
      const people = new Map<string, { id: string; displayName: string } | null>();
      for (const hash of new Set(cvHashes))
        people.set(hash, await findPerson(ctx, { type: 'cv_hash', value: hash }, job));
      const checks = await placesFor(ctx, { jobId, clientId: job.clientId ?? null }, people);
      // Every hash is a key of `people`, so of `checks`.
      return cvHashes.map((hash) => checks.get(hash) as CvCheck);
    },

    async checkCvEmails(
      ctx: WorkspaceContext,
      input: z.input<typeof checkCvEmailsInputSchema>,
    ): Promise<Map<string, CvCheck[]>> {
      const { jobId, emails } = checkCvEmailsInputSchema.parse(input);
      const job = await adding(ctx, jobId);
      const found = (await findPeopleByEmail?.(ctx, emails, job)) ?? new Map<string, never[]>();
      const people = new Map([...found.values()].flat().map((p) => [p.id, p]));
      const checks = await placesFor(ctx, { jobId, clientId: job.clientId ?? null }, people);
      // Every person found is a key of `people`, so of `checks`.
      return new Map([...found].map(([email, who]) => [email, who.map((p) => checks.get(p.id) as CvCheck)]));
    },

    /**
     * The same check for a sheet import's rows (AIV-P1-214), by the email each row is filed under, so it names the person
     * the add would reach. Not in the contract: sheet imports call it through their port.
     */
    async checkEmails(ctx: WorkspaceContext, jobId: string, emails: string[]): Promise<Map<string, CvCheck>> {
      const job = await adding(ctx, jobId);
      // shortcut: one findPerson per distinct email, as checkBatch does per CV (see its shortcut).
      const people = new Map<string, { id: string; displayName: string } | null>();
      for (const email of new Set(emails))
        people.set(email, await findPerson(ctx, { type: 'email', value: email }, job));
      return placesFor(ctx, { jobId, clientId: job.clientId ?? null }, people);
    },

    // shortcut: no paging; the ranked table (AIV-P1-034) shows the first 7 in the browser, page here past ~500 applicants.
    async listApplicationsForJob(ctx: WorkspaceContext, jobId: string): Promise<ApplicationListItem[]> {
      // An ungranted job is hidden by the jobs module's row-level security: not found, so nothing says it exists.
      const job = await jobResource(ctx, jobId);
      if (!job) throw new IntakeError('job_not_found');
      await authorize(ctx, 'candidate.view', job);
      return (await applicationsOf(ctx, [job.jobId])).get(job.jobId) ?? [];
    },

    listApplicationsForJobs: async (
      ctx: WorkspaceContext,
      jobIds: readonly string[],
    ): Promise<Map<string, ApplicationListItem[]>> => applicationsOf(ctx, await visibleJobs(ctx, jobIds)),

    async listPersonIds(ctx: WorkspaceContext, which: PeopleFilter): Promise<string[]> {
      // As listApplicationsOfPeople: no job named, so hiring owners and interviewers are refused; a recruiter in a
      // group reads the people on their jobs (ADR-029 point 11).
      await authorize(ctx, 'candidate.view', JOBS_IN_REACH);
      return storeFor(ctx.tx).listPersonIds(ctx.workspaceId, which, await reachJobIds(ctx));
    },

    async listApplicationsOfPeople(ctx: WorkspaceContext, personIds: string[]): Promise<PersonApplication[]> {
      // No job named: hiring owners and interviewers, who are job-scoped, are refused (AGENTS.md 1.3). A recruiter in a
      // group reads the applications on their jobs only: the person's other jobs are not listed, counted or named.
      await authorize(ctx, 'candidate.view', JOBS_IN_REACH);
      return personIds.length
        ? storeFor(ctx.tx).listAnyJobForPeople(ctx.workspaceId, personIds, await reachJobIds(ctx))
        : [];
    },

    async filesOfPerson(ctx: WorkspaceContext, personId: string): Promise<{ fileId: string; jobId: string }[]> {
      // SAFETY: a raw file's id is for those who may open it: no job named, so job-scoped roles are refused (AGENTS.md
      // 1.9), and a recruiter in a group is told of no job outside it (ADR-029 point 11).
      await authorize(ctx, 'file.download', JOBS_IN_REACH);
      const files = await storeFor(ctx.tx).filesOfPerson(ctx.workspaceId, personId);
      const seen = await reachJobIds(ctx);
      return seen ? files.filter((f) => seen.includes(f.jobId)) : files;
    },

    async listNewApplications(ctx: WorkspaceContext, jobId: string): Promise<NewApplication[]> {
      // As listApplicationsForJob: an ungranted job is not found, so nothing says it exists.
      const job = await jobResource(ctx, jobId);
      if (!job) throw new IntakeError('job_not_found');
      await authorize(ctx, 'candidate.view', job);
      return (await newApplicationsOf(ctx, [job.jobId])).get(job.jobId) ?? [];
    },

    listNewApplicationsForJobs: async (
      ctx: WorkspaceContext,
      jobIds: readonly string[],
    ): Promise<Map<string, NewApplication[]>> => newApplicationsOf(ctx, await visibleJobs(ctx, jobIds)),

    async countApplications(ctx: WorkspaceContext, jobId: string): Promise<number> {
      // As listApplicationsForJob: an ungranted job is not found, so a count never says it exists.
      const job = await jobResource(ctx, jobId);
      if (!job) throw new IntakeError('job_not_found');
      await authorize(ctx, 'candidate.view', job);
      return (await storeFor(ctx.tx).peopleOnJobs(ctx.workspaceId, [job.jobId])).get(job.jobId)?.size ?? 0;
    },

    async peopleOnJobs(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, ReadonlySet<string>>> {
      const visible = await visibleJobs(ctx, jobIds);
      const people = await storeFor(ctx.tx).peopleOnJobs(ctx.workspaceId, visible);
      return new Map(visible.map((jobId) => [jobId, people.get(jobId) ?? new Set<string>()]));
    },

    async countApplicationsBySource(ctx: WorkspaceContext, jobId: string): Promise<Partial<Record<Source, number>>> {
      // As countApplications: an ungranted job is not found, so no source count says it exists.
      const job = await jobResource(ctx, jobId);
      if (!job) throw new IntakeError('job_not_found');
      await authorize(ctx, 'candidate.view', job);
      return storeFor(ctx.tx).countBySource(ctx.workspaceId, jobId);
    },

    async latestBatch(ctx: WorkspaceContext, jobId: string): Promise<{ cvs: number; personIds: string[] } | null> {
      // As listApplicationsForJob: an ungranted job is not found, so nothing says it exists.
      const job = await jobResource(ctx, jobId);
      if (!job) throw new IntakeError('job_not_found');
      await authorize(ctx, 'candidate.view', job);
      return storeFor(ctx.tx).latestBatch(ctx.workspaceId, jobId);
    },

    async addLink(
      ctx: WorkspaceContext,
      applicationId: string,
      url: string,
      origin: LinkOrigin,
    ): Promise<{ sourceId: string }> {
      const store = storeFor(ctx.tx);
      const application = await store.findApplication(ctx.workspaceId, applicationId);
      if (!application) throw missingJobRecord(ctx, new IntakeError('application_not_found'));
      // The job comes from the stored application, never the request: a job the context cannot see is refused.
      const job = await jobResource(ctx, application.jobId);
      if (!job) throw new ForbiddenError();
      // SAFETY: admins and recruiters on the job only; hiring owners and interviewers are refused (AIV-P1-469).
      await authorize(ctx, 'application.add_link', job);
      await jobOpen(ctx, job.jobId);
      // shortcut: two adds of the same link at the same instant both pass this check (evidence still reads it once, per
      // candidate and URL); add a unique (application, link) table if pilot recruiters double-submit.
      if (await store.hasLink(ctx.workspaceId, applicationId, url)) throw new IntakeError('link_exists');
      const batchId = await store.batchOfApplication(ctx.workspaceId, applicationId);
      const applicantConsented = await store.hasApplicantConsent(ctx.workspaceId, applicationId);
      // An application from before batches (AIV-P1-104) is never read by the worker: refused, so nothing says "Reading…".
      if (!batchId && !applicantConsented) throw new IntakeError('link_not_readable');
      const source: ApplicationSource = {
        id: newId(),
        workspaceId: ctx.workspaceId,
        applicationId,
        source: 'recruiter',
        receivedAt: now(),
        fileIds: [],
        links: [url],
        githubLogin: null,
        cvHash: null,
        batchId,
        applyKey: null,
        applicantConsented,
        addedBy: ctx.userId,
      };
      await store.insertSource(source);
      await publishApplicationReceived(ctx.tx, source);
      // The audit write is the last statement before commit (AGENTS.md 3.6).
      await auditLinkAdded(ctx, { applicationId, jobId: application.jobId, sourceId: source.id, origin });
      return { sourceId: source.id };
    },

    async listAddedLinks(ctx: WorkspaceContext, applicationId: string) {
      const store = storeFor(ctx.tx);
      const application = await store.findApplication(ctx.workspaceId, applicationId);
      if (!application) throw missingJobRecord(ctx, new IntakeError('application_not_found'));
      const job = await jobResource(ctx, application.jobId);
      if (!job) throw new ForbiddenError();
      await authorize(ctx, 'candidate.view', job);
      return (await store.listAddedLinks(ctx.workspaceId, applicationId)).flatMap(
        ({ sourceId, links, addedBy, addedAt }) => links.map((url) => ({ sourceId, url, addedBy, addedAt })),
      );
    },

    async chooseForInterview(
      ctx: WorkspaceContext,
      raw: ChooseForInterviewInput,
      { connector, alongside, interviewerUserIds = [] }: ChooseOptions = {},
    ): Promise<ChooseForInterviewResult> {
      if (!interviews) throw new Error('Choosing for interview is not wired in this app');
      const input = chooseForInterviewInputSchema.parse(raw);
      const reason = input.reason.trim();
      if (!reason || reason.length > CHOICE_REASON_MAX) throw new IntakeError('reason_required');
      // Another workspace's job, or one the member is not granted, is not found: nothing says it exists.
      const job = await jobResource(ctx, input.jobId);
      if (!job) throw new IntakeError('job_not_found');
      // Admins and recruiters on the job; hiring owners and interviewers are refused (ForbiddenError, 403).
      await authorize(ctx, 'interview.schedule', job);
      await jobOpen(ctx, job.jobId);
      const store = storeFor(ctx.tx);
      const applications: Application[] = [];
      for (const id of new Set(input.applicationIds)) {
        const application = await store.findApplication(ctx.workspaceId, id);
        // SAFETY: every application must be this job's; one from another job refuses the whole choice, writing nothing.
        if (application?.jobId !== job.jobId) throw new IntakeError('not_on_job');
        applications.push(application);
      }
      // The Round 1 guide is written from the gaps (AIV-P2-160): someone not assessed yet refuses the whole choice.
      // SAFETY: mutation check: dropped this refusal -> held-applications.test.ts "Interview and evidence request" failed
      if (applications.some((a) => a.held && choosable(a))) throw new IntakeError('not_assessed');
      await interviews.holdForBooking(ctx, job.jobId, {
        applicationIds: applications.map((a) => a.id),
        round: 1,
        interviewerUserIds: [ctx.userId, ...interviewerUserIds],
      });
      const changes: StageChange[] = [];
      const chosen: ChooseForInterviewResult['chosen'] = [];
      const skipped: string[] = [];
      // In id order, so two choices of the same people hold their rows in one order and never wait on each other.
      for (const application of applications.toSorted((a, b) => a.id.localeCompare(b.id))) {
        // A removed application is restored to the job first (AIV-P1-465); a withdrawn one is the candidate's to end
        // (AIV-P3-014).
        if (application.stage === 'removed' || application.stage === 'withdrawn') {
          skipped.push(application.id);
          continue;
        }
        // SAFETY: someone already chosen gets no second Round 1 interview, and a recorded decision (Round 2 shortlist,
        // not advanced) is never reversed by a new choice (AIV-P2-012). moveStage is conditional, so a concurrent choice
        // of the same person, or the decision consumer moving them meanwhile, also lands here.
        if (
          chosenOrDecided(application.stage) ||
          !(await store.moveStage(ctx.workspaceId, application.id, application.stage, 'interview', {
            kind: 'user',
            userId: ctx.userId,
            reason,
          }))
        ) {
          skipped.push(application.id);
          continue;
        }
        const { interviewId } = await interviews.createInterview(ctx, {
          applicationId: application.id,
          round: 1,
          interviewerUserId: ctx.userId,
        });
        chosen.push({ applicationId: application.id, interviewId });
        changes.push({
          applicationId: application.id,
          personId: application.personId,
          jobId: job.jobId,
          from: application.stage,
          to: 'interview',
          interviewId,
          reason,
          ...(connector && { connector }),
        });
      }
      // Answered and audited in the order they were asked for.
      const asked = [...new Set(input.applicationIds)];
      const inOrder = (a: { applicationId: string }, b: { applicationId: string }) =>
        asked.indexOf(a.applicationId) - asked.indexOf(b.applicationId);
      chosen.sort(inOrder);
      changes.sort(inOrder);
      skipped.sort((a, b) => asked.indexOf(a) - asked.indexOf(b));
      await alongside?.(chosen);
      // The last statements before commit (AGENTS.md 3.6). Nothing here contacts the candidate (AGENTS.md 1.5).
      for (const change of changes) await auditStageChanged(ctx, change);
      return { chosen, skipped };
    },

    async moveFromInbox(ctx: WorkspaceContext, raw: MoveFromInboxInput): Promise<MoveFromInboxResult> {
      const input = moveFromInboxInputSchema.parse(raw);
      const store = storeFor(ctx.tx);
      const applications = await applicationsToTriage(ctx, input.applicationIds);
      const changes: StageChange[] = [];
      const picked: Application[] = [];
      const skipped: MoveFromInboxResult['skipped'] = [];
      for (const application of applications) {
        // Conditional on the stage read above, so a concurrent move or withdrawal lands here, never moved twice.
        const moved =
          NOT_YET_ASSESSED.includes(application.stage) &&
          (await store.moveStage(ctx.workspaceId, application.id, application.stage, input.to, {
            kind: 'user',
            userId: ctx.userId,
            reason: INBOX_MOVE_REASON[input.to],
          }));
        // shortcut: the reason comes from the stage read above, so one withdrawn between that read and the move says
        // "moved"; re-read the stage here if the Inbox ever needs to tell the two apart.
        if (!moved) {
          skipped.push({
            applicationId: application.id,
            reason: application.stage === 'withdrawn' ? 'withdrawn' : 'moved',
          });
          continue;
        }
        changes.push({
          applicationId: application.id,
          personId: application.personId,
          jobId: application.jobId,
          from: application.stage,
          to: input.to,
          reason: INBOX_MOVE_REASON[input.to],
        });
        picked.push(application);
      }
      // "Assess fully" starts the work for those it moved (AIV-P2-160).
      const released = input.to === 'assessing' ? await releaseHeld(ctx, picked) : [];
      // The last statements before commit (AGENTS.md 3.6). Nothing here contacts the candidate (AGENTS.md 1.5).
      for (const change of changes) await auditStageChanged(ctx, change);
      for (const application of released) await auditReleased(ctx, application);
      return { moved: changes.map((c) => c.applicationId), skipped };
    },

    /**
     * A person takes applications off their jobs after a preview (AIV-P1-465). Only one not yet chosen for interview
     * and in no decision pack moves; the rest are returned in `skipped`, unchanged. Each removed application's open
     * evidence request closes with it, so no reminder goes out. Nobody is contacted (AGENTS.md 1.5).
     */
    async removeFromJob(ctx: WorkspaceContext, raw: RemoveFromJobInput): Promise<RemoveFromJobResult> {
      if (!removal) throw new Error('Removing from a job is not wired in this app');
      const input = removeFromJobInputSchema.parse(raw);
      const note = input.reason === 'other' ? (input.note?.trim() ?? '') : null;
      if (note === '') throw new IntakeError('reason_required');
      const store = storeFor(ctx.tx);
      const applications = await applicationsToTriage(ctx, input.applicationIds);
      // shortcut: the pack read takes no row lock, so an Add to decision pack committing in the same instant can race a
      // removal; lock the application row (`for update`) before it if the pilot ever shows both landing.
      const packed = new Map<string, Set<string>>();
      for (const jobId of new Set(applications.map((a) => a.jobId)))
        packed.set(jobId, await removal.packedCandidates(ctx, jobId));
      const at = now();
      const reason = note ?? input.reason;
      const changes: StageChange[] = [];
      const skipped: RemoveFromJobResult['skipped'] = [];
      let requestsClosed = 0;
      for (const application of applications) {
        // SAFETY: someone in a decision pack, decided or not, leaves only through the pack's decision (AGENTS.md 1.5).
        if (packed.get(application.jobId)?.has(application.personId)) {
          skipped.push({ applicationId: application.id, reason: 'pack' });
          continue;
        }
        // Conditional on the stage read in this transaction, so one chosen for interview meanwhile is skipped.
        const moved =
          REMOVABLE.includes(application.stage) &&
          (await store.moveStage(
            ctx.workspaceId,
            application.id,
            application.stage,
            'removed',
            { kind: 'user', userId: ctx.userId, reason },
            { reason: input.reason, note, at },
          ));
        if (!moved) {
          const chosen = chosenOrDecided(application.stage) || application.stage === 'in_process';
          skipped.push({ applicationId: application.id, reason: chosen ? 'chosen' : 'moved' });
          continue;
        }
        if (await removal.closeOpenRequest(ctx, application.personId, application.jobId)) requestsClosed += 1;
        changes.push({
          applicationId: application.id,
          personId: application.personId,
          jobId: application.jobId,
          from: application.stage,
          to: 'removed',
          reason,
          removalReason: input.reason,
        });
      }
      // The last statements before commit (AGENTS.md 3.6).
      for (const change of changes) await auditStageChanged(ctx, change);
      return { removed: changes.map((c) => c.applicationId), requestsClosed, skipped };
    },

    /**
     * Undo, or "Restore to job" (AIV-P1-465): each removed application returns to the stage it was removed from. A
     * closed evidence request stays closed. Same access as `removeFromJob`.
     */
    async restoreToJob(ctx: WorkspaceContext, raw: RestoreToJobInput): Promise<RestoreToJobResult> {
      const input = restoreToJobInputSchema.parse(raw);
      const store = storeFor(ctx.tx);
      const applications = await applicationsToTriage(ctx, input.applicationIds);
      // A closed job takes nobody back until it is reopened (AIV-P1-517): refused before anything moves.
      for (const jobId of new Set(applications.map((a) => a.jobId))) await jobOpen(ctx, jobId);
      const changes: StageChange[] = [];
      const skipped: string[] = [];
      for (const application of applications) {
        const to = application.stage === 'removed' ? application.removedFromStage : null;
        const by = { kind: 'user', userId: ctx.userId, reason: RESTORED_REASON } as const;
        if (!to || !(await store.moveStage(ctx.workspaceId, application.id, 'removed', to, by))) {
          skipped.push(application.id);
          continue;
        }
        changes.push({
          applicationId: application.id,
          personId: application.personId,
          jobId: application.jobId,
          from: 'removed',
          to,
          reason: RESTORED_REASON,
        });
      }
      for (const change of changes) await auditStageChanged(ctx, change);
      return { restored: changes.map((c) => c.applicationId), skipped };
    },

    /** The demo seed's reset (AIV-P2-001): admins; refuses unless the workspace is flagged synthetic. */
    async purgeSyntheticApplications(ctx: WorkspaceContext): Promise<void> {
      await authorize(ctx, 'workspace.settings');
      if (!(await isSyntheticWorkspace(ctx))) throw new IntakeError('not_synthetic');
      await storeFor(ctx.tx).deleteAll(ctx.workspaceId);
    },
  };
}
