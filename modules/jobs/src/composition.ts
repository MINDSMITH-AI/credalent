// Builds the jobs module for an app (ADR-002: only apps import this).
import type { AiClient } from '@credalent/ai';
import type { AuditContract, NewEntry } from '@credalent/audit';
import type { Db, Tx } from '@credalent/db/client';
import { enqueue } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import { withWorkspace } from '@credalent/db/with-workspace';
import type { WorkspacesContract } from '@credalent/workspaces';
import { sql } from 'drizzle-orm';
import type { Handler } from '@credalent/db/consumer';
import { log } from '@credalent/observability';
import { catalogueEditor } from './application/catalogue-editor.ts';
import { catalogueHistory } from './application/catalogue-history.ts';
import { cataloguePublish } from './application/catalogue-publish.ts';
import { catalogueLive } from './application/catalogue-live.ts';
import { catalogueEval, runDraftEval, type EvalKeys, type EvalOutcome } from './application/catalogue-eval.ts';
import { domainDetection } from './application/detect-domain.ts';
import { detailsExtraction } from './application/extract-details.ts';
import { competencyDrafting } from './application/draft-competencies.ts';
import { autoList, jobsUseCases, slugOf, type Ports } from './application/jobs.ts';
import { libraryUseCases } from './application/library.ts';
import { listingAppeals, listingModeration } from './application/moderation.ts';
import { skillProposing } from './application/propose-skills.ts';
import { skillReview } from './application/skill-review.ts';
import {
  CatalogueEvalRequestedV1,
  JobPublishedV1,
  JobUnpublishedV1,
  JobCodeReadingOnV1,
  JobReopenedV1,
  RubricApprovedV1,
  RubricSubmittedV1,
  type ApplyReads,
  type ApprovedRubricReads,
  type CatalogueEditor,
  type CatalogueUsageReads,
  type CatalogueReads,
  type CompetencyDrafting,
  type DetailsExtracting,
  type DomainDetecting,
  type JobCounts,
  type JobsContract,
  type ListingAppeals,
  type ListingModeration,
  type PublicJobsContract,
  type SkillProposing,
  type SkillReview,
  type WorkspaceLibrary,
} from './contracts/index.ts';
import { readPublishedCatalogue } from './infrastructure/catalogue.ts';
import { libraryStore } from './infrastructure/library.ts';
import { draftStore } from './infrastructure/catalogue-draft.ts';
import { historyStore } from './infrastructure/catalogue-history.ts';
import { CATALOGUE_EVAL_SCOPE, evalStore, runStore } from './infrastructure/catalogue-eval.ts';
import { publishStore } from './infrastructure/catalogue-publish.ts';
import { proposalStore } from './infrastructure/skill-review.ts';
import { heaviestTwo } from './domain/apply.ts';
import { resolveSkills } from './domain/rubric-skills.ts';
import { APPLICATIONS_TIME_ZONE, applicationsState } from './domain/applications.ts';
import {
  findApplyJob,
  findBySlug,
  listingForApplicant,
  listOpen,
  setModeration,
  undecidedEverywhere,
  undecidedListings,
  workspaceOfOpenSlug,
} from './infrastructure/public-reads.ts';
import { listingDecisionStore } from './infrastructure/listing-decisions.ts';
import {
  approvedRubric,
  catalogueUse,
  countJobs,
  jobAsSystem,
  rubricApproverAsSystem,
  codeReadingOn,
  jobHiringOwner,
  jobStore,
  jobTitle,
  rubricGuides,
} from './infrastructure/repository.ts';
import { inbox, outbox } from './infrastructure/schema.ts';

// A job may be published and unpublished many times: each change is its own event.
const publishListingChange: Ports['publishListingChange'] = (ctx, { listed, jobId, occurredAt }) =>
  enqueue(ctx.tx, outbox, listed ? JobPublishedV1 : JobUnpublishedV1, {
    workspaceId: ctx.workspaceId,
    payload: { jobId },
    dedupeKey: `${listed ? 'job-published' : 'job-unpublished'}:${jobId}:${occurredAt.toISOString()}`,
    occurredAt,
  });

/**
 * Every call runs in the request's `withWorkspace` transaction (`ctx.tx`), so no pool is needed here.
 * `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one.
 */
export function createJobs(
  workspaces: Pick<
    WorkspacesContract,
    'authorize' | 'listClients' | 'clientName' | 'getWorkspace' | 'setJobOwner' | 'holdMembers' | 'keepNewJob'
  >,
  audit: Pick<AuditContract, 'record'>,
  now: () => Date = () => new Date(),
  // On where the app may send (OUTBOUND): approving a rubric then lists the job on the candidate site (autoList).
  { autoListing = false }: { autoListing?: boolean } = {},
): JobsContract {
  return jobsUseCases({
    autoListing,
    workspaceName: async (ctx) => (await workspaces.getWorkspace(ctx))?.name ?? null,
    storeFor: jobStore,
    authorize: (ctx, action, resource) => workspaces.authorize(ctx, action, resource),
    listClients: (ctx) => workspaces.listClients(ctx),
    clientName: (ctx, job) => workspaces.clientName(ctx, job),
    setJobOwner: (ctx, input) => workspaces.setJobOwner(ctx, input),
    holdMembers: (ctx) => workspaces.holdMembers(ctx),
    keepNewJob: (ctx, job) => workspaces.keepNewJob(ctx, job),
    publishedCatalogue: (ctx, version) => readPublishedCatalogue(ctx.tx, version),
    isSyntheticWorkspace: async (ctx) => (await workspaces.getWorkspace(ctx))?.synthetic === true,
    publishRubricApproved: (ctx, { occurredAt, ...payload }) =>
      enqueue(ctx.tx, outbox, RubricApprovedV1, {
        workspaceId: ctx.workspaceId,
        payload,
        dedupeKey: `rubric-approved:${payload.rubricVersionId}`,
        occurredAt,
      }),
    publishRubricSubmitted: (ctx, { occurredAt, ...payload }) =>
      enqueue(ctx.tx, outbox, RubricSubmittedV1, {
        workspaceId: ctx.workspaceId,
        payload,
        // A returned version sent again is a new ask.
        dedupeKey: `rubric-submitted:${payload.rubricVersionId}:${occurredAt.toISOString()}`,
        occurredAt,
      }),
    publishListingChange,
    publishCodeReadingOn: (ctx, { jobId, occurredAt }) =>
      enqueue(ctx.tx, outbox, JobCodeReadingOnV1, {
        workspaceId: ctx.workspaceId,
        payload: { jobId },
        dedupeKey: `code-reading-on:${jobId}:${occurredAt.toISOString()}`,
        occurredAt,
      }),
    publishReopened: (ctx, { jobId, occurredAt }) =>
      enqueue(ctx.tx, outbox, JobReopenedV1, {
        workspaceId: ctx.workspaceId,
        payload: { jobId },
        dedupeKey: `job-reopened:${jobId}:${occurredAt.toISOString()}`,
        occurredAt,
      }),
    skillLibrary: async (ctx, catalogue) => {
      const library = libraryStore(ctx.tx);
      return {
        revision: (await library.library(ctx.workspaceId))?.revision ?? null,
        skills: resolveSkills(catalogue, await library.definitions(ctx.workspaceId)),
      };
    },
    audit: (ctx, entry) =>
      audit.record({ tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } }, entry),
    newId: () => uuidv7(),
    now,
  });
}

/** The workspace library (AIV-P1-559): every call in the request's `withWorkspace` transaction, so no pool is needed. */
export function createLibrary(
  workspaces: Pick<WorkspacesContract, 'authorize'>,
  audit: Pick<AuditContract, 'record'>,
  now: () => Date = () => new Date(),
): WorkspaceLibrary {
  return libraryUseCases({
    storeFor: libraryStore,
    authorize: (ctx, action) => workspaces.authorize(ctx, action),
    publishedCatalogue: (ctx) => readPublishedCatalogue(ctx.tx),
    audit: (ctx, entry) =>
      audit.record({ tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } }, entry),
    newId: () => uuidv7(),
    now,
  });
}

/**
 * The candidate site's reads on the app's pool, with no workspace. Each call is its own transaction switched to
 * aivera_public (SET LOCAL ROLE, undone at commit or rollback), which can read the public columns of jobs.public_job
 * and nothing else, so a wrong query in a public read is refused. It does not stop injected SQL (RESET ROLE); all SQL
 * here is parameterised (AGENTS.md 3.10).
 */
export function createPublicJobs(db: Db, now: () => Date = () => new Date()): PublicJobsContract {
  const asPublic = <T>(read: (tx: Tx) => Promise<T>) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`set local role aivera_public`);
      return read(tx);
    });
  // The clock is read per call: applications open and close by the time of the request (AIV-P3-017).
  return {
    listPublicJobs: () => asPublic((tx) => listOpen(tx, now())),
    findPublicJob: (slug) => asPublic((tx) => findBySlug(tx, slug, now())),
  };
}

/**
 * The apply form's read (AIV-P3-008): the slug's workspace as aivera_public (the one private column its grant adds),
 * then the job and its approved rubric in that workspace's scoped transaction as aivera_app. Asked again by every send
 * and upload, so the application days are checked at that moment (AIV-P3-017).
 */
export function createApplyReads(db: Db, now: () => Date = () => new Date()): ApplyReads {
  return {
    async findApplyTarget(slug) {
      const workspaceId = await db.transaction(async (tx) => {
        await tx.execute(sql`set local role aivera_public`);
        return workspaceOfOpenSlug(tx, slug);
      });
      if (!workspaceId) return null;
      return withWorkspace(db, workspaceId, async (tx) => {
        const listed = await findApplyJob(tx, workspaceId, slug);
        if (!listed) return null;
        const { applicationsOpenOn: _opens, applicationsCloseOn, ...found } = listed;
        const state = applicationsState(listed, APPLICATIONS_TIME_ZONE, now());
        if (state !== 'open')
          return state === 'closed' && applicationsCloseOn ? { closedOn: applicationsCloseOn } : null;
        const rubric = await approvedRubric(tx, workspaceId, found.jobId);
        const forClient = Boolean((await jobAsSystem(tx, workspaceId, found.jobId))?.clientId);
        return rubric
          ? {
              workspaceId,
              ...found,
              // SAFETY: read from the guide, not the listing, so a client's job is given the general sentence here too (AIV-P1-781).
              competencies: heaviestTwo(rubric.competencies).map((c) =>
                forClient ? { ...c, candidateEvidence: null } : c,
              ),
              competencyCount: rubric.competencies.length,
            }
          : null;
      });
    },
  };
}

/** What a workspace's jobs use of the catalogue, for the operator console (ADR-012 point 6): counts in its own scoped transaction. */
export function createCatalogueUsage(db: Db): CatalogueUsageReads {
  return {
    workspaceUse: (workspaceId, platformCompetencies) =>
      withWorkspace(db, workspaceId, (tx) => catalogueUse(tx, workspaceId, platformCompetencies)),
  };
}

/** The operator console's job count (ADR-012 point 6), each call in the workspace's own scoped transaction. */
export function createJobCounts(db: Db): JobCounts {
  return { countJobs: (workspaceId) => withWorkspace(db, workspaceId, (tx) => countJobs(tx, workspaceId)) };
}

/**
 * The operator console's moderation of job listings (AIV-P5-026, #530): each call in the workspace's own scoped
 * transaction as the app role, with the job scope set to all for that transaction only (ADR-012 point 6).
 */
export function createListingModeration(
  db: Db,
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>,
  now: () => Date = () => new Date(),
  /** The workspaces composition's `clientsAsSystem`; without it an accepted appeal never puts a client's job back. */
  clientsOf: (tx: Tx, workspaceId: string) => Promise<readonly { id: string; name: string }[]> = async () => [],
): ListingModeration {
  return listingModeration({
    inWorkspace: (workspaceId, work) =>
      withWorkspace(db, workspaceId, async (tx) => {
        await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
        return work(tx);
      }),
    storeFor: jobStore,
    publishListingChange,
    undecided: undecidedListings,
    undecidedEverywhere: () =>
      db.transaction(async (tx) => {
        await tx.execute(sql`set local role aivera_public`);
        return undecidedEverywhere(tx);
      }),
    setModeration,
    decisionsFor: listingDecisionStore,
    clientName: async (tx, workspaceId, clientId) =>
      (await clientsOf(tx, workspaceId)).find((c) => c.id === clientId)?.name ?? null,
    newId: () => uuidv7(),
    audit,
    now,
  });
}

/** An owner's appeal of a moderation decision (AIV-P5-062), in the member's own workspace transaction. */
export const createListingAppeals = (
  workspaces: Pick<WorkspacesContract, 'authorize'>,
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>,
  now: () => Date = () => new Date(),
): ListingAppeals =>
  listingAppeals({
    storeFor: jobStore,
    decisionsFor: listingDecisionStore,
    authorize: (ctx, action, resource) => workspaces.authorize(ctx, action, resource),
    audit,
    now,
  });

/**
 * The catalogue in the database (ADR-013 point 15) on the app's pool, with no workspace: the tables are platform tables.
 * Each read is one read-only snapshot.
 * shortcut: every read queries the database; cache a published version by its number (it never changes) if the reads
 * show in request latency.
 */
export function createCatalogueReads(db: Db): CatalogueReads {
  return {
    getPublishedCatalogue: () =>
      db.transaction(readPublishedCatalogue, { isolationLevel: 'repeatable read', accessMode: 'read only' }),
  };
}

/**
 * The catalogue editor (ADR-013 points 3 to 6, 15) on the app's pool, with no workspace: platform tables. Each call is
 * one transaction, its platform audit entry last. For /ops only, behind platformOperator() (architecture rule
 * `operator-only-writes`).
 */
export function createCatalogueEditor(
  db: Db,
  audit: Pick<AuditContract, 'recordPlatform'>,
  now: () => Date = () => new Date(),
): CatalogueEditor {
  const snapshot = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;
  return {
    ...catalogueEditor({
      inTransaction: (work) => db.transaction((tx) => work(draftStore(tx, audit))),
      inSnapshot: (work) => db.transaction((tx) => work(draftStore(tx, audit)), snapshot),
      now,
    }),
    // The request writes the outbox, whose tenant policy needs a workspace: the eval's fixed scope (AIV-P2-048).
    ...catalogueEval({
      inTransaction: (work) => withWorkspace(db, CATALOGUE_EVAL_SCOPE, (tx) => work(evalStore(tx, audit))),
      inSnapshot: (work) => db.transaction((tx) => work(evalStore(tx, audit)), snapshot),
      newId: uuidv7,
      now,
    }),
    // Save is live (AIV-P2-136): one transaction over the draft and publish stores, one save at a time.
    live: catalogueLive({
      inTransaction: (work) =>
        db.transaction((tx) =>
          work(
            {
              ...draftStore(tx, audit),
              ...publishStore(tx, audit),
              lockCatalogue: async () =>
                void (await tx.execute(sql`select pg_advisory_xact_lock(hashtext('jobs.catalogue'))`)),
            },
            tx,
          ),
        ),
      now,
    }),
    ...cataloguePublish({ inTransaction: (work) => db.transaction((tx) => work(publishStore(tx, audit))), now }),
    ...catalogueHistory({ inSnapshot: (work) => db.transaction((tx) => work(historyStore(tx)), snapshot) }),
  };
}

/**
 * The skills review queue (AIV-P1-558) on the app's pool, with no workspace: a platform table. Listing and rejecting are
 * for /ops only, behind platformOperator(); `proposeSkills` is the intake, which holds no workspace, job or person.
 */
export function createSkillReview(
  db: Db,
  audit: Pick<AuditContract, 'recordPlatform'>,
  now: () => Date = () => new Date(),
): SkillReview {
  return skillReview({
    inTransaction: (work) => db.transaction((tx) => work(proposalStore(tx, audit))),
    now,
    newId: uuidv7,
  });
}

/** The worker queue the catalogue eval job is consumed from (infra/modules/messaging.bicep). */
export const CATALOGUE_EVAL_QUEUE = 'jobs';

/**
 * The catalogue eval worker job (AIV-P2-048) for `CATALOGUE_EVAL_QUEUE`. `evaluate` runs the golden sets with the run's
 * keys within the tokens left today; the worker binds it to `@credalent/ai/evals` and the environment's AI deployment.
 * Logs carry the run id, version and counts, never a golden case's text.
 */
export function createCatalogueEvalHandler(config: {
  evaluate: (keys: EvalKeys, tokensLeftToday: number) => Promise<EvalOutcome>;
  now: () => Date;
}): Handler<{ runId: string }> {
  return {
    event: CatalogueEvalRequestedV1,
    inbox,
    consumer: 'jobs.catalogue.eval',
    holdsWhileCalling: true,
    async handle(tx, { runId }) {
      const end = await runDraftEval(runStore(tx), runId, config);
      if (end)
        log.info(
          {
            area: 'jobs',
            'catalogue.run.id': runId,
            code: end.status,
            'credalent.catalogue.version': end.version,
            'credalent.catalogue.eval_tokens': end.tokens,
            'credalent.catalogue.eval_failed_cases': end.failed,
          },
          'catalogue eval finished',
        );
    },
  };
}

/** "Draft competencies" on the app's AI client (`createAiClient` with the workspaces budget store). */
export const createCompetencyDrafting = (ai: Pick<AiClient, 'generateStructured'>): CompetencyDrafting =>
  competencyDrafting(ai);

/** "Propose skills from a job description" (AIV-P1-558) on the app's AI client, filing in `review`'s queue. */
export const createSkillProposing = (
  ai: Pick<AiClient, 'generateStructured'>,
  review: Pick<SkillReview, 'proposeSkills'>,
): SkillProposing => skillProposing(ai, review);

/** "Read the job's details" (AIV-P1-670) on the app's AI client, as `createCompetencyDrafting`. */
export const createDetailsExtraction = (ai: Pick<AiClient, 'generateStructured'>): DetailsExtracting =>
  detailsExtraction(ai);

/** "Detect the job's industry" on the app's AI client, as `createCompetencyDrafting`. */
export const createDomainDetection = (ai: Pick<AiClient, 'generateStructured'>): DomainDetecting => domainDetection(ai);

/**
 * A job's approved rubric version for worker jobs (AIV-P1-072: grading repository skill signals), in the consumer's
 * workspace-scoped transaction. No session: the worker acts for the workspace whose message it handles. Not authorised
 * itself: the web app's ranked table (AIV-P1-034) calls it in the member's transaction only after `listRanking`
 * authorised the job.
 */
export const createApprovedRubricReads = (): ApprovedRubricReads => ({ approvedRubric, rubricGuides });

/** A job's title as the system reads it, for the candidate upload portal (AIV-P1-041); null when there is no such job. */
export const readJobTitleAsSystem = jobTitle;

/** A job's title, stage and client as the system reads them, for the time a candidate chooses by a signed link (AIV-P1-312). */
export const readJobAsSystem = jobAsSystem;

/** Who approved a scoring guide version: they are not told their own approval (AIV-P1-788). */
export const readRubricApproverAsSystem = rubricApproverAsSystem;

/** Whether the job's candidates' own code is to be read (AIV-P1-194), as the system reads it. */
export const readCodeReadingOnAsSystem = codeReadingOn;

/** The candidate's own list's read of a job they applied to (AIV-P3-012): its public listing only. */
export const readListingAsSystem = listingForApplicant;

/**
 * A job's title and its approved rubric's domain pack by name ("Payments and fintech"; null: none), as the system:
 * what the interview guide (AIV-P2-003) grounds its questions in. Null when there is no such job.
 */
export async function readJobDomainAsSystem(tx: Tx, workspaceId: string, jobId: string) {
  const title = await jobTitle(tx, workspaceId, jobId);
  if (title === null) return null;
  // A rubric's pack competencies name their domain pack; the published catalogue has its name.
  const key = (await approvedRubric(tx, workspaceId, jobId))?.competencies.find((c) => c.packKey)?.packKey;
  const pack = key ? (await readPublishedCatalogue(tx)).packs.find((p) => p.key === key) : undefined;
  return { title, domainPack: pack?.label.en ?? null };
}
/** A job's hiring owner as the system reads it, for the insights read model's hiring manager hours (AIV-P2-026). */
export const readJobHiringOwnerAsSystem = jobHiringOwner;

/**
 * The one-off listing of jobs from before every open job was listed (owner, 18 Dec 2026, AIV-P1-668): in each given
 * workspace's own scoped transaction with the job scope lifted, every job gets its public slug; a job a recruiter had
 * unpublished is set hidden (their decision stands, AGENTS.md 1.5); every not closed job with an approved guide is listed
 * as `autoList` allows (a hidden one unlisted). Audited as the system with `via: backfill`. Idempotent. `clientsOf` reads
 * the workspace's clients (the workspaces composition), whose names must not appear on a listing. Returns how many jobs
 * were listed.
 */
export function createListingBackfill(
  db: Db,
  audit: Pick<AuditContract, 'record'>,
  clientsOf: (tx: Tx, workspaceId: string) => Promise<readonly { id: string; name: string }[]>,
  now: () => Date = () => new Date(),
) {
  return async (workspaces: readonly { id: string; name: string }[]): Promise<number> => {
    let listed = 0;
    for (const { id: workspaceId, name } of workspaces) {
      listed += await withWorkspace(db, workspaceId, async (tx) => {
        await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
        const store = jobStore(tx);
        const ctx = { tx, workspaceId };
        const clients = await clientsOf(tx, workspaceId);
        const record = (entry: NewEntry) => audit.record({ tx, workspaceId, actor: { type: 'system' } }, entry);
        const ports = { storeFor: jobStore, newId: () => uuidv7(), publishListingChange };
        let count = 0;
        for (const listedJob of await store.listJobs(workspaceId)) {
          let job = { ...listedJob, publicSlug: await slugOf(ports, ctx, listedJob) };
          // Published once, off now, not closed: a recruiter's Unpublish (or a moderator's Remove).
          // shortcut: also matches a job published, closed and reopened before AIV-P1-668 (reopen did not relist then); the
          // person can show it again from the job header, upgrade if the audit log must tell the two apart.
          if (job.publishedAt && !job.published && job.stage !== 'closed' && !job.hiddenFromCandidates) {
            await store.setHidden(workspaceId, job.id, true);
            job = { ...job, hiddenFromCandidates: true };
            await record({
              action: 'job.hidden',
              subject: { type: 'job', id: job.id },
              before: { hidden: false },
              after: { hidden: true, via: 'backfill' },
            });
          }
          const approved = await store.approvedVersion(workspaceId, job.id);
          if (!approved) continue;
          const clientName = clients.find((c) => c.id === job.clientId)?.name ?? null;
          const outcome = await autoList(
            ports,
            ctx,
            job,
            approved.id,
            { workspaceName: name, clientName, at: now(), via: 'backfill' },
            record,
          );
          if (outcome === 'listed') count++;
        }
        return count;
      });
    }
    return listed;
  };
}

/** Read only while a workspace's admin allows support in (AIV-P5-083): called only from server/operator.ts. */
export { supportGuidesAsSystem, supportJobsAsSystem } from './infrastructure/supportReads.ts';
