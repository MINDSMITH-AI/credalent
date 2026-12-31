// Builds the evidence module for an app (ADR-002: only apps import this).
import { credentialStore } from './infrastructure/credentialStore.ts';
import { credentialUseCases } from './application/credentials.ts';
import { authorshipOf } from './application/repositoryRead.ts';
import { codeReadingUseCases, readCandidateCode, type CodeReadingPorts } from './application/codeReading.ts';
import { codeReadingStore } from './infrastructure/codeReadingStore.ts';
import { backlogCounts } from './infrastructure/backlog.ts';
import { isIndependent } from './domain/corroboration.ts';
import { ownNamesFromCv } from './domain/cv.ts';
import {
  classifyAuthorship,
  othersCommitted,
  parseRepositoryUrl,
  provenLogin,
  strengthCapOf,
} from './domain/repository.ts';
import { createHash, randomBytes } from 'node:crypto';
import {
  BudgetExceeded,
  ContentFiltered,
  MAP_TO_COMPETENCY_VERSION,
  mapToCompetencyRequests,
  readCodeRequest,
  READ_CODE_VERSION,
  CANDIDATE_PLACEHOLDER,
  compareExcerptsRequest,
  draftInvitationRequest,
  draftRequestRequest,
  flaggedPairs,
  InvalidCitation,
  SchemaMismatch,
  SourceTooLong,
  UncitedOutput,
  modelOf,
  parseCvRequest,
  type AiClient,
  type Identifiers,
} from '@credalent/ai';
import type { AuditContract } from '@credalent/audit';
import {
  isModelOutage,
  MODEL_RETRY_MS,
  PermanentFailure,
  type Handler,
  type Scheduler,
  type Steps,
} from '@credalent/db/consumer';
import type { Db, Tx } from '@credalent/db';
import { enqueue, enqueueOnce, newEnvelope, type Envelope, type EventDefinition } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import { readDocumentLinks } from '@credalent/documents';
import { ApplicationReceivedV1, ApplicationReleasedV1 } from '@credalent/intake';
import { invitationDraftUseCases } from './application/invitationDraft.ts';
import { readOrKeep, type HoldPorts } from './application/keptReads.ts';
import { keptReadStore } from './infrastructure/keptReadStore.ts';
import { JobCodeReadingOnV1, JobReopenedV1, RubricApprovedV1 } from '@credalent/jobs';
import { asWholeWorkspace, withWorkspace } from '@credalent/db/with-workspace';
import { FileCleanV1, FileRejectedV1 } from '@credalent/files';
import { annotateSpan, log, withSpan } from '@credalent/observability';
import { eq, sql } from 'drizzle-orm';
import { budgetResetAt } from './domain/budget.ts';
import { mappingMethod, servedBy } from './domain/mapping.ts';
import { followUpPolicy } from './domain/request.ts';
import { askedSkills } from './domain/code-selection.ts';
import { canonicalize, isTestingRubric, targetSkills } from './domain/skill-signals/classify.ts';
import { cvParseUseCases, parseCv, parseOutcome, type CvPorts, type ParsePorts } from './application/cvParse.ts';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { documentReadUseCases, readDocument, type DocumentPorts, type ReadPorts } from './application/documentRead.ts';
import { evidenceUseCases, type Ports } from './application/evidence.ts';
import { followUpDue, startFollowUps, type FollowUpPorts } from './application/followUps.ts';
import { linkReadUseCases, queueLinkRead, readLink, type FetchPage, type LinkPorts } from './application/linkRead.ts';
import { MappingBusy, mapEvidence, mappingUseCases, type MappingPorts } from './application/mapping.ts';
import {
  type ApprovedRubricPort,
  GitHubAppUnavailable,
  GitHubRateLimited,
  queueArrivalReads,
  queueOutdatedRefreshes,
  queueRepositoryRead,
  readRepository,
  refreshStaleRepositorySources,
  repositoryReadUseCases,
  type ArrivalPorts,
  type RepositoryPorts,
} from './application/repositoryRead.ts';
import {
  recordNotDelivered,
  recordRequestOutcome,
  requestUseCases,
  type NotDelivered,
  type OutcomePorts,
  type RequestOutcome,
  type RequestPorts,
} from './application/requests.ts';
import {
  ContradictionResolvedV1,
  CvParseRequestedV1,
  DocumentReadRequestedV1,
  EvidenceMappedV1,
  EvidenceMappingFailedV1,
  EvidenceCodeReadingRequestedV1,
  EvidenceMappingRequestedV1,
  EvidenceRecordedV1,
  EvidenceRequestAnsweredV1,
  EvidenceRequestFollowUpDueV1,
  EvidenceRequestOpenedV1,
  EvidenceRequestQuietV1,
  EvidenceRequestSentV1,
  GitHubProfileExpandRequestedV1,
  LinkReadRequestedV1,
  RepositoryReadRequestedV1,
  RepositoryRefreshRequestedV1,
  type EvidenceContract,
  type EvidenceBacklog,
} from './contracts/index.ts';
import { cvParseStore } from './infrastructure/cvParseStore.ts';
import { createDocumentIntelligence, type DocumentIntelligenceConfig } from './infrastructure/documentIntelligence.ts';
import { documentReadStore } from './infrastructure/documentReadStore.ts';
import { createGitHub, type GitHubConfig } from './infrastructure/github.ts';
import { createLinkFetcher } from './infrastructure/linkFetch.ts';
import { readLocally } from './infrastructure/localLayout.ts';
import { linkReadStore } from './infrastructure/linkReadStore.ts';
import { profileExpansionStore } from './infrastructure/profileExpansionStore.ts';
import { hasMappingRun, mappingStore } from './infrastructure/mappingStore.ts';
import {
  expandProfile,
  listedProfileUseCases,
  queueProfileExpansion,
  type ExpansionQueuePorts,
} from './application/profileExpansion.ts';
import {
  evidenceStore,
  evidenceSignatures,
  readFileOwnersAsSystem,
  readsPending,
} from './infrastructure/repository.ts';
import { proofStore, proofsFor } from './infrastructure/githubProofStore.ts';
import { repositoryReadStore, onGitHubProof } from './infrastructure/repositoryReadStore.ts';
import { answerStore, requestStore } from './infrastructure/requestStore.ts';
import { requestQuestionStore } from './infrastructure/requestQuestionStore.ts';
import { questionUseCases } from './application/questions.ts';
import { inbox, outbox, portalToken } from './infrastructure/schema.ts';

import { portalUseCases, type PortalPorts } from './application/portal.ts';
import { ingestAnswered, portalSubmissionUseCases } from './application/portalSubmissions.ts';
import { portalSubmissionStore } from './infrastructure/portalSubmissionStore.ts';
import { indexEvidence, SEARCH_OWNER, searchUseCases, type EvidenceSearch } from './application/search.ts';
import { createSearchIndex, ownerIdsInTx, removeOwnersInTx } from '@credalent/ai/search';

export { evidenceErasure as personErasure, personFileIds } from './infrastructure/erasure.ts';

export { createLinkFetcher, type Resolve } from './infrastructure/linkFetch.ts';
// A person's evidence for a duplicate merge (AIV-P1-018); apps wire it into `createCandidates`.
export { createEvidenceRecords } from './infrastructure/mergeRecords.ts';

/** The queue RepositoryReadRequested.v1 and RepositoryRefreshRequested.v1 go to (infra/modules/messaging.bicep). */
export const EVIDENCE_QUEUE = 'evidence';

const publishDocumentReadRequested: DocumentPorts['publishReadRequested'] = (tx, source) =>
  enqueue(tx, outbox, DocumentReadRequestedV1, {
    workspaceId: source.workspaceId,
    payload: { candidateId: source.candidateId, sourceId: source.id },
    dedupeKey: `document-read:${source.id}`,
    occurredAt: source.createdAt,
  });

const publishReadRequested: RepositoryPorts['publishReadRequested'] = (tx, source) =>
  enqueue(tx, outbox, RepositoryReadRequestedV1, {
    workspaceId: source.workspaceId,
    payload: { candidateId: source.candidateId, sourceId: source.id },
    dedupeKey: `repository-read:${source.id}`,
    occurredAt: source.createdAt,
  });

const publishParseRequested: CvPorts['publishParseRequested'] = (tx, source, dedupeKey = `cv-parse:${source.id}`) =>
  enqueue(tx, outbox, CvParseRequestedV1, {
    workspaceId: source.workspaceId,
    payload: { candidateId: source.candidateId, sourceId: source.id },
    dedupeKey,
    occurredAt: source.createdAt,
  });

const publishExpandRequested: ExpansionQueuePorts['publishExpandRequested'] = (tx, expansion, occurredAt) =>
  enqueue(tx, outbox, GitHubProfileExpandRequestedV1, {
    workspaceId: expansion.workspaceId,
    payload: { candidateId: expansion.candidateId, expansionId: expansion.id },
    dedupeKey: `profile-expand:${expansion.id}`,
    occurredAt,
  });

const publishLinkReadRequested: LinkPorts['publishLinkReadRequested'] = (
  tx,
  source,
  dedupeKey = `link-read:${source.id}`,
) =>
  enqueue(tx, outbox, LinkReadRequestedV1, {
    workspaceId: source.workspaceId,
    payload: { candidateId: source.candidateId, sourceId: source.id },
    dedupeKey,
    occurredAt: source.createdAt,
  });

const publishRecorded: Ports['publishRecorded'] = (
  tx,
  source,
  itemIds,
  dedupeKey = `source:${source.id}`,
  classifierVersion,
  githubProven,
) =>
  enqueue(tx, outbox, EvidenceRecordedV1, {
    workspaceId: source.workspaceId,
    payload: {
      candidateId: source.candidateId,
      sourceId: source.id,
      itemIds,
      ...(classifierVersion && { classifierVersion }),
      ...(githubProven && { githubProven: true as const }),
    },
    dedupeKey,
    occurredAt: source.createdAt,
  });

const publishRefreshRequested: RepositoryPorts['publishRefreshRequested'] = (
  tx,
  { workspaceId, candidateId, jobId, at, dedupeKey },
) =>
  enqueue(tx, outbox, RepositoryRefreshRequestedV1, {
    workspaceId,
    payload: { candidateId, jobId },
    // By default every request is its own: a refresh is idempotent, and a later one must not be dropped as a duplicate.
    dedupeKey: dedupeKey ?? `repository-refresh:${uuidv7()}`,
    occurredAt: at,
  });

const publishContradictionResolved: Ports['publishContradictionResolved'] = (
  tx,
  { workspaceId, ...payload },
  occurredAt,
) =>
  enqueue(tx, outbox, ContradictionResolvedV1, {
    workspaceId,
    payload,
    dedupeKey: `contradiction-resolved:${payload.comparisonId}`,
    occurredAt,
  });

const publishMappingRequested: Ports['publishMappingRequested'] = (tx, { workspaceId, ...payload }, occurredAt) =>
  enqueue(tx, outbox, EvidenceMappingRequestedV1, {
    workspaceId,
    payload,
    // Every resolution asks once; a later one must not be dropped as a duplicate.
    dedupeKey: `mapping:resolution:${uuidv7()}`,
    occurredAt,
  });

const logFlagged: Ports['logFlagged'] = ({ similarity, ...ids }) =>
  log.info({ ...ids, 'credalent.evidence.similarity': similarity }, 'evidence near-duplicate flagged');
const sha1: Ports['sha1'] = (input) => createHash('sha1').update(input).digest();

/** The candidate as the system reads it (the candidates module's `readPersonAsSystem`), in the worker's transaction. */
export type ReadPerson = (
  tx: Tx,
  workspaceId: string,
  personId: string,
) => Promise<{ displayName: string; unnamed: boolean; emails: string[]; phones: string[] } | null>;

/**
 * The names the people's CVs give them, in both scripts, read from each CV's kept text (AIV-P1-758): a bilingual CV
 * holds a name the record does not, and every AI call that sends or quotes it hides both. `name` is the record's, null
 * for the intake placeholder. Personal data: never log it.
 */
// shortcut: a CV with no kept text (last read before AIV-P1-754, or its parse did not finish) adds no name, so only the
// record's is hidden, as before; keep the text when such a CV is read again if pilot data holds any.
export async function cvNamesAsSystem(
  tx: Tx,
  workspaceId: string,
  people: readonly { id: string; name: string | null }[],
): Promise<string[]> {
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const texts = await cvParseStore(tx).keptTexts(workspaceId, [...nameOf.keys()]);
  return [...new Set(texts.flatMap((t) => ownNamesFromCv(t.text, nameOf.get(t.candidateId) ?? null)))];
}

/**
 * A candidate's identifiers for the other modules' AI calls, as the system reads them (ADR-006 point 7): none when there
 * is no such person, so the call is not made. `readPerson` is the candidates module's `readPersonAsSystem`.
 */
export const candidateIdentifiersAsSystem = async (
  readPerson: ReadPerson,
  tx: Tx,
  workspaceId: string,
  candidateId: string,
): Promise<Identifiers | undefined> => (await candidateOf(readPerson, tx, workspaceId, candidateId)).identifiers;

/**
 * The identifiers `@credalent/ai` replaces in every evidence prompt (ADR-006 point 7, AIV-P1-080), and the name it puts
 * back where model text shown to a recruiter carries the placeholder. No person means no identifiers: the call then
 * fails closed (`MissingIdentifiers`) and the delivery retries.
 */
async function candidateOf(readPerson: ReadPerson, tx: Tx, workspaceId: string, candidateId: string) {
  const person = await readPerson(tx, workspaceId, candidateId);
  const name = person && !person.unnamed ? person.displayName : null;
  return identifiersOfPerson(person, person ? await cvNamesAsSystem(tx, workspaceId, [{ id: candidateId, name }]) : []);
}

/** `candidateOf` for a person already read; `cvNames` are the names their CVs give (AIV-P1-090, AIV-P1-758). */
function identifiersOfPerson(person: Awaited<ReturnType<ReadPerson>>, cvNames: string[]) {
  // The intake placeholder is no name: redacting it would hide nothing (AIV-P1-090).
  // shortcut: an unnamed applicant's non-CV sources (links, documents) go out with no name to redact, since none is known
  // until a CV parse finds one; fail closed here if pilot links or documents show names.
  const identifiers: Identifiers | undefined = person
    ? {
        names: [...(person.unnamed ? [] : [person.displayName]), ...cvNames],
        emails: person.emails,
        phones: person.phones,
      }
    : undefined;
  const named = <T>(value: T): T => {
    if (!person) return value;
    if (typeof value === 'string') return value.replaceAll(CANDIDATE_PLACEHOLDER, person.displayName) as T;
    if (Array.isArray(value)) return value.map(named) as T;
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, named(child)])) as T;
    return value;
  };
  return { identifiers, named };
}

/**
 * Every call runs in the request's `withWorkspace` transaction (`ctx.tx`), so no pool is needed here.
 * `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one.
 */
export function createEvidence(
  workspaces: Pick<WorkspacesContract, 'authorize' | 'getWorkspace' | 'getSettings' | 'jobsInReach'>,
  audit: Pick<AuditContract, 'record'>,
  now: () => Date = () => new Date(),
  // Fails closed: with no resolver a hiring owner or interviewer reads nothing (the intake module's resolver, AIV-P1-091).
  candidateJob: Ports['candidateJob'] = async () => null,
  /** Drafting an evidence request's message (AIV-P1-038) and an invitation (AIV-P2-157); without it every draft is the template. */
  drafting?: { ai: Pick<AiClient, 'generateStructured'>; readPerson: ReadPerson },
  /** Evidence by meaning (AIV-P1-162): search over `search.chunk` and the names to redact; without it, unavailable. */
  search?: EvidenceSearch,
  /** The jobs module's approved rubric read, for competency asks (AIV-P1-455); without it none is drafted. */
  approvedRubric?: ApprovedRubricPort,
  /**
   * The people a recruiter in a group reaches (the intake module's `createPeopleInReach`, ADR-029 point 11); without it
   * such a recruiter reaches no candidate where a call names no job.
   */
  peopleInReach?: Ports['peopleInReach'],
  /** Counting a CV's new links before a re-read (AIV-P1-703), and how long a read waits before it is stuck (AIV-P1-705). */
  cvs: Pick<Parameters<typeof cvParseUseCases>[0], 'readFile' | 'stuckMs'> = {},
): EvidenceContract {
  const jobsInReach: RequestPorts['jobsInReach'] = (ctx) => workspaces.jobsInReach(ctx);
  const ports: Ports = {
    storeFor: evidenceStore,
    publishRecorded,
    publishContradictionResolved,
    publishMappingRequested,
    candidateJob,
    ...(peopleInReach && { peopleInReach }),
    authorize: (ctx, action, resource) => workspaces.authorize(ctx, action, resource),
    isSyntheticWorkspace: async (ctx) => (await workspaces.getWorkspace(ctx))?.synthetic === true,
    timeZone: async (ctx) => (await workspaces.getSettings(ctx)).timeZone,
    audit: (ctx, entry) =>
      audit.record({ tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } }, entry),
    logFlagged,
    sha1,
    newId: () => uuidv7(),
    now,
  };
  return {
    ...evidenceUseCases(ports),
    async getGitHubProofs(ctx, candidateId, jobId) {
      const job = await candidateJob(ctx, candidateId, jobId);
      await ports.authorize(ctx, 'candidate.view', job ?? undefined);
      return job ? proofsFor(ctx.tx, ctx.workspaceId, candidateId) : [];
    },
    ...searchUseCases({
      ...ports,
      ...(search && {
        search: {
          ...search,
          // SAFETY: every name in the workspace is redacted from a query, also of a person a recruiter in a group
          // does not see (ADR-029 point 11): read as the workspace. The names only redact; none goes back to the member.
          names: (tx, workspaceId) => asWholeWorkspace(tx, () => search.names(tx, workspaceId)),
        },
      }),
    }),
    ...repositoryReadUseCases({
      ...ports,
      readStoreFor: repositoryReadStore,
      publishReadRequested,
      publishRefreshRequested,
    }),
    ...mappingUseCases({ ...ports, mappingStoreFor: mappingStore }),
    ...codeReadingUseCases({ ...ports, storeFor: codeReadingStore, readStoreFor: repositoryReadStore }),
    ...portalSubmissionUseCases({ ...ports, submissionStoreFor: portalSubmissionStore }),
    ...questionUseCases({
      ...ports,
      jobsInReach,
      requestStoreFor: requestStore,
      requestQuestionStoreFor: requestQuestionStore,
      submissionStoreFor: portalSubmissionStore,
      recordWorkSample: evidenceUseCases(ports).recordWorkSample,
      ...(approvedRubric && { approvedRubric }),
    }),
    ...credentialUseCases({ ...ports, credentialStoreFor: credentialStore }),
    ...listedProfileUseCases({
      ...ports,
      profileStoreFor: profileExpansionStore,
      readStoreFor: repositoryReadStore,
      linkStoreFor: linkReadStore,
    }),
    ...cvParseUseCases({
      ...ports,
      ...cvs,
      readLocally,
      readLinks: readDocumentLinks,
      knownLinks: async (tx, workspaceId, candidateId) =>
        new Set([
          ...(await repositoryReadStore(tx).listForCandidate(workspaceId, candidateId)).map((r) => r.url),
          ...(await linkReadStore(tx).listForCandidate(workspaceId, candidateId)).map((r) => r.url),
          ...(await profileExpansionStore(tx).listForCandidate(workspaceId, candidateId)).map((p) => p.login),
          ...(await keptReadStore(tx).addresses(workspaceId, candidateId)),
        ]),
      cvStoreFor: cvParseStore,
      mappingStoreFor: mappingStore,
      publishParseRequested,
    }),
    ...documentReadUseCases({
      ...ports,
      cvStoreFor: cvParseStore,
      documentStoreFor: documentReadStore,
      publishReadRequested: publishDocumentReadRequested,
    }),
    ...linkReadUseCases({
      ...ports,
      cvStoreFor: cvParseStore,
      linkStoreFor: linkReadStore,
      publishLinkReadRequested,
    }),
    ...invitationDraftUseCases({
      ...ports,
      jobsInReach,
      ...(drafting && {
        draftWorks: async (ctx, { candidateId, jobId }) => {
          const { identifiers } = await candidateOf(drafting.readPerson, ctx.tx, ctx.workspaceId, candidateId);
          const { workspaceId } = ctx;
          return async (sources) => {
            const { works } = await drafting.ai.generateStructured({
              ...draftInvitationRequest(sources.map(({ itemId, ...source }) => ({ id: itemId, ...source }))),
              workspaceId,
              jobId,
              identifiers,
            });
            return works.map((w) => ({ phrase: w.phrase, itemIds: w.citations.map((c) => c.sourceId) }));
          };
        },
      }),
    }),
    ...requestUseCases({
      ...ports,
      ...outcomePorts(now),
      jobsInReach,
      hasQuestions: async (tx, workspaceId, requestId) =>
        (await requestQuestionStore(tx).list(workspaceId, requestId)).length > 0,
      mappingStoreFor: mappingStore,
      profileStoreFor: profileExpansionStore,
      linkStoreFor: linkReadStore,
      ...(approvedRubric && { approvedRubric }),
      followUpSettings: async (ctx) => followUpPolicy(await workspaces.getSettings(ctx)),
      ...(drafting && {
        draftAsks: async (ctx, candidateId) => {
          const { identifiers } = await candidateOf(drafting.readPerson, ctx.tx, ctx.workspaceId, candidateId);
          const { workspaceId } = ctx;
          // Called after the read's transaction ends: it uses no `ctx`, so it holds no connection (AIV-P1-169).
          return async (items) => {
            const answer = await drafting.ai.generateStructured({
              // Every item is a claim in the candidate's own account, so each is redacted as strictly as a CV is.
              ...draftRequestRequest(items.map((i) => ({ id: i.itemId, kind: 'cv' as const, text: i.text }))),
              workspaceId,
              identifiers,
            });
            // In the items' order: the schema rejects an answer whose ask i cites anything but item i.
            return { phrases: answer.asks.map((a) => a.phrase), examples: answer.examples };
          };
        },
      }),
      logDraftFailed: (requestId, errorType) =>
        log.warn(
          { area: 'evidence', requestId, 'error.type': errorType },
          'evidence request draft fell back to the template',
        ),
      newToken: () => {
        const token = randomBytes(32).toString('base64url');
        return { token, hash: hashToken(token) };
      },
      hashToken,
    }),
  };
}

const outcomePorts = (now: () => Date): OutcomePorts => ({
  requestStoreFor: requestStore,
  publishRequestEvent: (tx, request, status) =>
    enqueue(tx, outbox, REQUEST_EVENTS[status], {
      workspaceId: request.workspaceId,
      payload: { requestId: request.id, candidateId: request.candidateId, jobId: request.jobId },
      dedupeKey: `request:${request.id}:${status}`,
      occurredAt: now(),
    }),
});

/**
 * The candidate's evidence for one job as the system reads it, in a worker job's workspace-scoped transaction with no
 * member: what the assessment worker scores (AIV-P1-031). As `listEvidenceForCandidate`: only the job's links, from
 * the candidate's newest mapping run for it.
 */
export const readEvidenceForJobAsSystem = async (tx: Tx, workspaceId: string, candidateId: string, jobId: string) => {
  const items = await evidenceStore(tx).list(workspaceId, { candidateId }, jobId);
  const files = items.filter(
    (i) =>
      i.source.kind === 'repository' &&
      i.excerptSpan &&
      i.createdAt.getTime() === i.source.checkedAt?.getTime() &&
      !i.competencies.length,
  );
  if (!files.length) return items;
  const store = repositoryReadStore(tx);
  const reads = await store.listForCandidates(workspaceId, [candidateId]);
  const proofs = await store.proofs(workspaceId, [candidateId]);
  const logins = [
    ...proofs.map((p) => p.login),
    ...reads.flatMap((r) => (r.read.githubLogin ? [r.read.githubLogin] : [])),
  ].map((l) => l.toLowerCase());
  for (const { read, source } of reads) {
    const selection = read.codeSelection;
    const measured = authorshipOf(read);
    if (!selection || !measured) continue;
    const authorship = classifyAuthorship(measured);
    if (authorship === 'unmatched') continue;
    const loginProven = !!provenLogin(read, proofs);
    const strength = strengthCapOf(authorship, loginProven);
    if (strength === 'claim') continue;
    const owner = parseRepositoryUrl(read.url)?.owner ?? null;
    const independent =
      !!owner &&
      isIndependent(
        {
          id: source.id,
          kind: 'repository',
          sharedHistory: othersCommitted(measured),
          loginProven,
          via: read.via,
          owner,
          pullRequests: [],
        },
        logins,
      );
    for (const file of files) {
      if (file.sourceId !== source.id || file.createdAt.getTime() !== source.checkedAt?.getTime()) continue;
      const competencyIds = selection.competencies
        .filter((c) => c.read.includes(file.excerptSpan ?? ''))
        .map((c) => c.competencyId);
      if (competencyIds.length) file.skillCode = { commit: selection.commitSha, competencyIds, independent, strength };
    }
  }
  return items;
};

/**
 * Whether this person's evidence was already checked for the job since `since`, when their application arrived
 * (AIV-P5-045): a run before it (a talent-match run on someone who had not applied) does not count. For the composition
 * roots, which decide what a check costs; this module knows nothing of that. Not authorised itself.
 */
export const readCheckedSinceAsSystem = (
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  jobId: string,
  since: Date,
) => hasMappingRun(tx, workspaceId, candidateId, jobId, { since });

/** A mapping the worker could not schedule again (AIV-P5-043): "could not assess", with "Try again". */
export const recordMappingFailureAsSystem = (
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  jobId: string,
  at: Date,
) => mappingStore(tx).fail(workspaceId, candidateId, jobId, at, 'failed');

/** One evidence request's asker, job, person and status as the system reads it, or null (AIV-P2-179). Not authorised itself. */
export const readRequestAsSystem = async (tx: Tx, workspaceId: string, requestId: string) => {
  const found = await requestStore(tx).get(workspaceId, requestId);
  return (
    found && {
      requestedBy: found.requestedBy,
      jobId: found.jobId,
      candidateId: found.candidateId,
      status: found.status,
    }
  );
};

export { readInspectedItemIdsAsSystem, readItemIdsButNotesAsSystem } from './infrastructure/repository.ts';

/**
 * What a recruiter in a group reaches in the files module (ADR-029 point 11), for its `inReach` port: a file a person
 * on a job they see is held with (a source's file for any of the person's jobs, an evidence request's answer for its
 * own job only), and the evidence requests (a portal upload's uploader) on the jobs they see. Asked only for such a
 * recruiter; the files module authorises.
 * A file an application arrived with that evidence never held (a CV before its parse is queued, an attachment that is
 * not a CV) is linked only in intake: `filesOnJobs` is intake's read of the files on applications of the jobs she sees,
 * which the app supplies; without it such a file is not hers to open.
 */
export const createFilesInReach = (
  workspaces: Pick<WorkspacesContract, 'jobsInReach'>,
  peopleInReach: NonNullable<Ports['peopleInReach']>,
  filesOnJobs?: (tx: Tx, workspaceId: string, jobIds: readonly string[]) => Promise<readonly string[]>,
) => ({
  async files(ctx: WorkspaceContext, fileIds: readonly string[]): Promise<Set<string>> {
    const people = await peopleInReach(ctx);
    if (!people) return new Set(fileIds);
    const owners = await readFileOwnersAsSystem(ctx.tx, ctx.workspaceId, fileIds);
    const jobs = (await workspaces.jobsInReach(ctx)) ?? [];
    const arrived = new Set(
      filesOnJobs && jobs.length
        ? await filesOnJobs(
            ctx.tx,
            ctx.workspaceId,
            jobs.map((j) => j.jobId),
          )
        : [],
    );
    return new Set([
      ...owners
        .filter((o) => people.get(o.candidateId)?.jobs.some((j) => !o.jobId || j.jobId === o.jobId))
        .map((o) => o.fileId),
      ...fileIds.filter((id) => arrived.has(id)),
    ]);
  },
  async uploaders(ctx: WorkspaceContext, requestIds: readonly string[]): Promise<Set<string>> {
    const jobs = await workspaces.jobsInReach(ctx);
    if (!jobs) return new Set(requestIds);
    const requests = requestStore(ctx.tx);
    const seen = new Set<string>();
    for (const id of requestIds) {
      const found = await requests.get(ctx.workspaceId, id);
      if (found && jobs.some((j) => j.jobId === found.jobId)) seen.add(id);
    }
    return seen;
  },
});

export { seedRepositoryRead } from './infrastructure/repositoryReadStore.ts';

/**
 * The "What would change this" checks of the candidate's newest evidence mapping for the job (AIV-P1-027), as the
 * system: what the interview guide (AIV-P2-003) aims its questions with, in the worker's workspace transaction.
 */
export const readEvidenceChangesAsSystem = async (tx: Tx, workspaceId: string, candidateId: string, jobId: string) =>
  (await mappingStore(tx).newest(workspaceId, candidateId, jobId))?.changes ?? [];

/**
 * Several candidates' evidence for one job, as `readEvidenceForJobAsSystem` reads one candidate's, in one read: what the
 * job's evidence by competency resolves its cited items against (AIV-P1-105). Unauthorised: the caller has authorised
 * the job and passes only its ranked candidates.
 */
export const readJobEvidenceAsSystem = async (
  tx: Tx,
  workspaceId: string,
  candidateIds: readonly string[],
  jobId: string,
) => (candidateIds.length === 0 ? [] : evidenceStore(tx).list(workspaceId, { candidateIds }, jobId));

/**
 * Records a request's outcome as the system, in a workspace-scoped transaction with no member: for the follow-up
 * worker (AIV-P1-040) and the portal (AIV-P1-041). It can never send.
 */
export function createRequestOutcomeRecorder(now: () => Date = () => new Date()) {
  const ports = outcomePorts(now);
  return (tx: Tx, workspaceId: string, requestId: string, outcome: RequestOutcome) =>
    recordRequestOutcome(ports, tx, workspaceId, requestId, outcome);
}

/**
 * The automatic follow-up jobs on the evidence queue (AIV-P1-040): `EvidenceRequestSent.v1` schedules a request's first
 * slot, and each `EvidenceRequestFollowUpDue.v1` sends its reminder (`queueReminder`, the notifications module's
 * `createReminderQueue`) or flags the request quiet, auditing as the system.
 */
// shortcut: a withdrawn application does not stop its request's reminders, as nothing moves an application to
// `withdrawn` yet; read intake's stage here (ApplicationsPort) when withdrawal ships.
export function createFollowUpHandlers(config: {
  scheduler: Scheduler;
  queueReminder: (
    ctx: { tx: Tx; workspaceId: string },
    input: { causedBy: string; last: boolean },
  ) => Promise<{ messageId: string } | null>;
  audit: Pick<AuditContract, 'record'>;
  now: () => Date;
}): Handler<unknown>[] {
  const { scheduler, now } = config;
  const ports: FollowUpPorts = {
    ...outcomePorts(now),
    now,
    schedule: async (workspaceId, requestId, slot, at) =>
      void (await scheduler.schedule(
        EVIDENCE_QUEUE,
        newEnvelope(EvidenceRequestFollowUpDueV1, { workspaceId, payload: { requestId, slot }, occurredAt: now() }),
        at,
      )),
    queueReminder: async (tx, workspaceId, requestId, last) =>
      (await config.queueReminder({ tx, workspaceId }, { causedBy: requestId, last })) !== null,
    audit: (tx, workspaceId, entry) => config.audit.record({ tx, workspaceId, actor: { type: 'system' } }, entry),
  };
  return [
    {
      event: EvidenceRequestSentV1,
      inbox,
      consumer: 'evidence.follow-up.sent',
      handle: (tx, { requestId }, envelope) => startFollowUps(ports, tx, envelope.workspaceId, requestId),
    } satisfies Handler<{ requestId: string; candidateId: string; jobId: string }>,
    {
      event: EvidenceRequestFollowUpDueV1,
      inbox,
      consumer: 'evidence.follow-up.due',
      handle: (tx, { requestId, slot }, envelope) => followUpDue(ports, tx, envelope.workspaceId, requestId, slot),
    } satisfies Handler<{ requestId: string; slot: number }>,
  ] as Handler<unknown>[];
}

/**
 * The worker job `evidence.request.not-delivered` on the evidence queue (AIV-P1-170): an evidence request's email the
 * notifications module reports as not delivered is recorded on the request, for its profile and My desk. `event` is
 * the notifications module's EmailNotDelivered.v1, passed in by the worker (a module talks to another only through
 * events and contracts). Logs ids and the failure only (AGENTS.md 1.2).
 */
export function createNotDeliveredHandler<P extends NotDelivered>(config: {
  event: EventDefinition<P>;
  now?: () => Date;
}): Handler<P> {
  const now = config.now ?? (() => new Date());
  return {
    event: config.event,
    inbox,
    consumer: 'evidence.request.not-delivered',
    async handle(tx, payload, { workspaceId }) {
      if (await recordNotDelivered({ requestStoreFor: requestStore }, tx, workspaceId, payload, now()))
        log.info(
          { requestId: payload.causedBy, 'notification.id': payload.messageId, code: payload.status },
          'evidence request email not delivered',
        );
    },
  };
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * The candidate upload portal (AIV-P1-041) on the app's pool: the link's hash is looked up in a transaction switched to
 * aivera_public (SET LOCAL ROLE, undone at its end), which may read only the token columns grants.sql names; the request
 * is then read and answered in the token's workspace-scoped transaction as aivera_app. The reads of the job, the
 * candidate and the files module come from the app's composition root, as the system.
 */
export function createEvidencePortal(config: {
  exchangeGitHubCode?: PortalPorts['exchange'];
  db: Db;
  readPerson: ReadPerson;
  readJobTitle: (tx: Tx, workspaceId: string, jobId: string) => Promise<string | null>;
  readCompetencies: (
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ) => Promise<{ id: string; name: string; type?: 'mandatory' | 'desirable'; weightPercent?: number }[]>;
  cleanPortalFile: PortalPorts['cleanPortalFile'];
  takesAnswers: PortalPorts['takesAnswers'];
  /** The files module's deletion of the request's own uploads (`createPortalUploads().deleteUploads`), AIV-P1-042. */
  deletePortalFiles: PortalPorts['deletePortalFiles'];
  audit: Pick<AuditContract, 'record'>;
  /**
   * Runs in the candidate's send transaction once the request is answered (AIV-P2-163: the notifications module's
   * `createAnswerNotice`, which tells the member who created it). Opaque ids only.
   */
  onAnswered?: (
    tx: Tx,
    request: { workspaceId: string; id: string; candidateId: string; jobId: string; requestedBy: string },
  ) => Promise<void>;
  now?: () => Date;
}) {
  const { db, readPerson, readJobTitle, readCompetencies, cleanPortalFile, takesAnswers, deletePortalFiles } = config;
  const now = config.now ?? (() => new Date());
  const outcomes = outcomePorts(now);
  return portalUseCases({
    ...outcomes,
    async publishRequestEvent(tx, request, status) {
      await outcomes.publishRequestEvent(tx, request, status);
      // SAFETY: mutation check: removed the status check -> evidence-answered-email "Scenario: Sara sends …" failed
      if (status === 'answered') await config.onAnswered?.(tx, request);
    },
    hash: hashToken,
    proofStore,
    newState: () => randomBytes(32).toString('base64url'),
    canProve: !!config.exchangeGitHubCode,
    exchange: config.exchangeGitHubCode ?? (async () => null),
    async provenLogin(tx, request) {
      if (!request.confirmedLogin || !request.loginSourceId) return null;
      const proofs = await proofsFor(tx, request.workspaceId, request.candidateId);
      return proofs.some((proof) => proof.login === request.confirmedLogin) ? request.confirmedLogin : null;
    },
    async publishProof({ tx, workspaceId, request }, sourceId, login, at) {
      const { candidateId, id: requestId, jobId } = request;
      await onGitHubProof(tx, workspaceId, candidateId, login, at);
      await enqueue(tx, outbox, EvidenceRecordedV1, {
        workspaceId,
        payload: { candidateId, sourceId, itemIds: [], githubProven: true },
        dedupeKey: `proof:${requestId}:${at.toISOString()}`,
        occurredAt: at,
      });
      await config.audit.record(
        { tx, workspaceId, actor: { type: 'system' } },
        {
          action: 'github_login.proven',
          subject: { type: 'evidence_request', id: requestId },
          after: { candidateId, jobId, requestId },
        },
      );
    },
    findToken: (hash) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`set local role aivera_public`);
        // The policy shows aivera_public only the row with this hash (portal_token_public_read).
        await tx.execute(sql`select set_config('app.portal_token_hash', ${hash}, true)`);
        const [found] = await tx
          .select({
            workspaceId: portalToken.workspaceId,
            requestId: portalToken.requestId,
            expiresAt: portalToken.expiresAt,
          })
          .from(portalToken)
          .where(eq(portalToken.tokenHash, hash));
        return found ?? null;
      }),
    inWorkspace: (workspaceId, work) => withWorkspace(db, workspaceId, work),
    answerStoreFor: answerStore,
    requestQuestionStoreFor: requestQuestionStore,
    cleanPortalFile,
    takesAnswers,
    deletePortalFiles,
    submissionStoreFor: portalSubmissionStore,
    publishMappingRequested,
    audit: (tx, workspaceId, candidateId, entry) =>
      config.audit.record({ tx, workspaceId, actor: { type: 'candidate', id: candidateId } }, entry),
    async describe(tx, { workspaceId, jobId, candidateId }) {
      // One after another: the reads share the transaction, and the jobs reads lift its job scope for themselves.
      const jobTitle = await readJobTitle(tx, workspaceId, jobId);
      const person = await readPerson(tx, workspaceId, candidateId);
      const competencies = await readCompetencies(tx, workspaceId, jobId);
      return {
        // shortcut: a job read as missing shows no title rather than failing the page; jobs are archived, not deleted.
        jobTitle: jobTitle ?? '',
        candidateName: person && !person.unnamed ? person.displayName : null,
        competencyNames: new Map(competencies.map((c) => [c.id, c.name])),
        competencies,
      };
    },
    now,
  });
}

/**
 * The worker job `evidence.request.answered` on the evidence queue (AIV-P1-042): turns a sent request's answers into
 * `portal_submission` sources and queues their reads, or maps the interview choices at once (`ingestAnswered`). It runs
 * in every environment (AIV-P2-179 routes the event everywhere); where nothing reads documents or links, the queued
 * reads wait unsent in the outbox until it is configured.
 */
export function createRequestAnsweredHandler(
  config: {
    now?: () => Date;
    /** The candidates module's person read: its `synthetic` flag marks the answers to a request of asks only. */
    readPerson?: (tx: Tx, workspaceId: string, personId: string) => Promise<{ synthetic: boolean } | null>;
  } = {},
): Handler<{
  requestId: string;
  candidateId: string;
  jobId: string;
}> {
  const now = config.now ?? (() => new Date());
  return {
    event: EvidenceRequestAnsweredV1,
    inbox,
    consumer: 'evidence.request.answered',
    async handle(tx, { requestId }, { workspaceId }) {
      const done = await ingestAnswered(
        {
          storeFor: evidenceStore,
          requestStoreFor: requestStore,
          answerStoreFor: answerStore,
          submissionStoreFor: portalSubmissionStore,
          documentStoreFor: documentReadStore,
          publishReadRequested: publishDocumentReadRequested,
          linkStoreFor: linkReadStore,
          publishLinkReadRequested,
          publishMappingRequested,
          newId: uuidv7,
          now,
          ...(config.readPerson && {
            personSynthetic: async (t: Tx, w: string, candidateId: string) =>
              (await config.readPerson?.(t, w, candidateId))?.synthetic ?? null,
          }),
        },
        tx,
        workspaceId,
        requestId,
      );
      // Counts only (AGENTS.md 1.2).
      if (done)
        log.info(
          { requestId, 'credalent.evidence.sources': done.sources, 'credalent.evidence.deferred': done.deferred },
          'evidence request answers queued for reading',
        );
    },
  };
}

const REQUEST_EVENTS = {
  sent: EvidenceRequestSentV1,
  opened: EvidenceRequestOpenedV1,
  answered: EvidenceRequestAnsweredV1,
  quiet: EvidenceRequestQuietV1,
} as const;

/** The same request again on the evidence queue, for just after GitHub's rate limit resets. */
async function reschedule<P>(
  scheduler: Scheduler,
  event: EventDefinition<P>,
  envelope: Envelope,
  payload: P,
  resetAt: Date,
  now: () => Date,
) {
  const next = newEnvelope(event, { workspaceId: envelope.workspaceId, payload, occurredAt: now() });
  await scheduler.schedule(EVIDENCE_QUEUE, next, new Date(resetAt.getTime() + 1000));
  log.info({ 'outbox.event_id': envelope.id }, 'github read rescheduled after its rate limit');
}

// shortcut: a fixed 15-minute retry for as long as the reader app is unavailable (no exponential back-off); revisit if
// pilot operators see the alert fire for days.
const READER_APP_RETRY_MS = 15 * 60_000;

/** Logs the failed delivery (status and message id only, AGENTS.md 1.2) and schedules the same request again. */
async function rescheduleForReaderApp<P>(
  scheduler: Scheduler,
  event: EventDefinition<P>,
  envelope: Envelope,
  payload: P,
  error: GitHubAppUnavailable,
  now: () => Date,
) {
  log.warn(
    { code: 'reader_app_unavailable', 'http.status': error.status, 'outbox.event_id': envelope.id },
    'github reader app unavailable',
  );
  const next = newEnvelope(event, { workspaceId: envelope.workspaceId, payload, occurredAt: now() });
  await scheduler.schedule(EVIDENCE_QUEUE, next, new Date(now().getTime() + READER_APP_RETRY_MS));
}

/** The same request on the evidence queue after the daily AI budget resets (AIV-P1-089); nothing is marked failed. */
async function rescheduleForBudget<P>(
  scheduler: Scheduler,
  event: EventDefinition<P>,
  workspaceId: string,
  payload: P,
  now: () => Date,
) {
  const at = now();
  // shortcut: every request lands at 00:05 exactly (mapping requests then coalesce behind the first, AIV-P1-184; CV
  // parses do not); add jitter and a deterministic message id per candidate, job and day if a spent budget fans out
  // many calls.
  await scheduler.schedule(
    EVIDENCE_QUEUE,
    newEnvelope(event, { workspaceId, payload, occurredAt: at }),
    budgetResetAt(at),
  );
  log.info(
    { 'workspace.id': workspaceId, 'event.type': event.type },
    'ai work rescheduled after the daily token budget',
  );
}

/** How long a mapping request waits behind a run in flight for the same candidate and job (AIV-P1-184). */
const MAPPING_BUSY_DELAY_MS = 10_000;
/** How often a match mapping looks again for the reads it waits on (AIV-P2-021), and for how long: under the run's stall. */
const MATCH_READ_WAIT_MS = 60_000;
const MATCH_READ_GIVE_UP_MS = 30 * 60_000;

/**
 * An answer a retry cannot fix, or a text the content filter refuses, is dead-lettered on the first delivery (AIV-P1-089);
 * the refusal is recorded as `refused`, with no retry (AIV-P1-167).
 */
const permanent = (error: unknown): error is Error =>
  error instanceof ContentFiltered ||
  error instanceof InvalidCitation ||
  error instanceof SchemaMismatch ||
  error instanceof UncitedOutput ||
  error instanceof SourceTooLong;

/** What the jobs a candidate applied to ask a read for (AIV-P1-186, AIV-P1-193), from their approved rubrics. */
type RubricReads = {
  approvedRubric: ApprovedRubricPort;
  /** The jobs module's `rubricGuides`: a competency whose guide has code anchors gets its own files chosen. */
  rubricGuides: NonNullable<MappingPorts['rubricGuides']>;
  jobsForCandidate: ApplicationsPort['jobsForCandidate'];
};

const rubricsOf = (config: RubricReads) => async (tx: Tx, workspaceId: string, candidateId: string) => {
  let testing = false;
  let hasSkills = false;
  const anchored: { competencyId: string; skills: string[] }[][] = [];
  for (const jobId of await config.jobsForCandidate(tx, workspaceId, candidateId)) {
    const rubric = await config.approvedRubric(tx, workspaceId, jobId);
    if (!rubric) continue;
    hasSkills ||= rubric.competencies.some((c) => c.skillNames?.length);
    testing ||= isTestingRubric(rubric.competencies);
    const guides = await config.rubricGuides(tx, workspaceId, jobId);
    const asked = askedSkills(rubric.competencies.filter((c) => c.skillNames?.length || guides.get(c.id)?.anchors));
    if (asked.length) anchored.push(asked);
  }
  return { testing, anchored, hasSkills };
};

/**
 * The worker job `evidence.repository.read` on the evidence queue. When GitHub's rate limit is spent, the same request
 * is scheduled on Service Bus for just after `x-ratelimit-reset` and this delivery completes: before anything is
 * written the source simply stays pending; when only the skill-signal file reads were cut short, the read is stored
 * with that coverage gap and the retry reads those files again. No error reaches the recruiter.
 */
export function createRepositoryReadHandler(
  config: RubricReads & { github: GitHubConfig; scheduler: Scheduler; now?: () => Date },
): Handler<{ candidateId: string; sourceId: string; githubProven?: true | undefined }> {
  const now = config.now ?? (() => new Date());
  const github = createGitHub({ now, ...config.github });
  return {
    event: RepositoryReadRequestedV1,
    inbox,
    consumer: 'evidence.repository.read',
    async run(steps, payload, envelope) {
      let retryAt: Date | null;
      try {
        ({ retryAt } = await readRepository(
          {
            readStoreFor: repositoryReadStore,
            publishRecorded,
            newId: uuidv7,
            now,
            github,
            rubricsOf: rubricsOf(config),
          },
          steps,
          envelope.workspaceId,
          payload.sourceId,
          payload.githubProven,
        ));
      } catch (error) {
        if (error instanceof GitHubAppUnavailable) {
          // The read stays pending, flagged so the profile says why; nothing else was written.
          await steps.read((tx) =>
            repositoryReadStore(tx).markReaderAppUnavailable(envelope.workspaceId, payload.sourceId),
          );
          return rescheduleForReaderApp(config.scheduler, RepositoryReadRequestedV1, envelope, payload, error, now);
        }
        if (!(error instanceof GitHubRateLimited)) throw error;
        retryAt = error.resetAt;
      }
      if (retryAt) await reschedule(config.scheduler, RepositoryReadRequestedV1, envelope, payload, retryAt, now);
    },
  };
}

/**
 * The worker job `evidence.repository.refresh-stale` on the evidence queue (AIV-P1-072): re-reads the candidate's stale
 * repository sources and grades them against the job's approved rubric version, which `approvedRubric` reads (the jobs
 * module's `createApprovedRubricReads`). A rate limit writes nothing and reschedules the request, as the read does.
 */
export function createRepositoryRefreshHandler(
  config: RubricReads & { github: GitHubConfig; scheduler: Scheduler; now?: () => Date },
): Handler<{ candidateId: string; jobId: string }> {
  const now = config.now ?? (() => new Date());
  const github = createGitHub({ now, ...config.github });
  const ports = {
    readStoreFor: repositoryReadStore,
    publishRecorded,
    newId: uuidv7,
    now,
    github,
    approvedRubric: config.approvedRubric,
    rubricsOf: rubricsOf(config),
  };
  return {
    event: RepositoryRefreshRequestedV1,
    inbox,
    consumer: 'evidence.repository.refresh-stale',
    holdsWhileCalling: true,
    async handle(tx, payload, envelope) {
      let retryAt: Date | null;
      try {
        ({ retryAt } = await refreshStaleRepositorySources(
          ports,
          tx,
          envelope.workspaceId,
          payload.candidateId,
          payload.jobId,
        ));
      } catch (error) {
        if (!(error instanceof GitHubAppUnavailable)) throw error;
        return rescheduleForReaderApp(config.scheduler, RepositoryRefreshRequestedV1, envelope, payload, error, now);
      }
      if (retryAt) await reschedule(config.scheduler, RepositoryRefreshRequestedV1, envelope, payload, retryAt, now);
      log.info({ 'outbox.event_id': envelope.id, rescheduled: retryAt !== null }, 'repository sources refreshed');
    },
  };
}

// Longer than a release takes to stop the previous worker (Container Apps, single revision: it goes once the new one is
// ready, then has 60 s; a failed deploy's smoke test rolls back within minutes), so it never maps these the old way.
const REMAP_DELAY_MS = 10 * 60_000;

/**
 * The worker's sweep at start (AIV-P1-744): after a release changes the mapping method, everyone in play is mapped again
 * with no one pressing anything. Per workspace, in its own transaction under its RLS, one `EvidenceMappingRequested.v1`
 * per application in play (not ended or held) on a job that is not closed and has an approved rubric. The outbox writes
 * a dedupe key once and the app can never delete it, so a pair is requested once per method, and a later start asks only
 * for pairs never requested (a reopened job, a restored application). `requested` counts the rows written. A source
 * already mapped this way costs no model call, and it decides nothing.
 * shortcut: the requests share each workspace's daily token budget with ALL its AI work (match runs stop at 75% of it);
 * what the budget leaves is rescheduled together for 00:05 UTC, ahead of the next day's work, possibly for days.
 * shortcut: a pair already requested is not asked again: one whose re-map failed or was refused, or that the old worker
 * took or remapped after the delay (a stuck rollout, a rollback), keeps that grade until something else maps it.
 */
export function createMappingRemapSweep(config: {
  db: Db;
  /** The active workspaces' opaque ids. */
  workspaceIds(): Promise<string[]>;
  /** The intake module's `readApplicationsInPlayAsSystem`. */
  applicationsInPlay(tx: Tx, workspaceId: string): Promise<{ candidateId: string; jobId: string }[]>;
  /** The jobs module's `readJobAsSystem`. */
  jobOf(tx: Tx, workspaceId: string, jobId: string): Promise<{ stage: string } | null>;
  approvedRubric: MappingPorts['approvedRubric'];
  now?: () => Date;
}): () => Promise<{ workspaces: number; requested: number; failed: number }> {
  const now = config.now ?? (() => new Date());
  const prefix = `mapping:method:${mappingMethod(MAP_TO_COMPETENCY_VERSION)}:`;
  const request = async (tx: Tx, workspaceId: string) => {
    const applications = await config.applicationsInPlay(tx, workspaceId);
    const jobs = new Set<string>();
    for (const jobId of new Set(applications.map((a) => a.jobId))) {
      const job = await config.jobOf(tx, workspaceId, jobId);
      if (job && job.stage !== 'closed' && (await config.approvedRubric(tx, workspaceId, jobId))) jobs.add(jobId);
    }
    const inScope = applications.filter((a) => jobs.has(a.jobId));
    // The request's time is the delivery's, so a run the old worker makes before then never serves it (`servedBy`).
    const at = new Date(now().getTime() + REMAP_DELAY_MS);
    let written = 0;
    for (const { candidateId, jobId } of inScope)
      if (
        await enqueueOnce(tx, outbox, EvidenceMappingRequestedV1, {
          workspaceId,
          payload: { candidateId, jobId },
          dedupeKey: `${prefix}${candidateId}:${jobId}`,
          occurredAt: at,
        })
      )
        written++;
    return written;
  };
  return async () => {
    const ids = await config.workspaceIds();
    let requested = 0;
    let failed = 0;
    for (const workspaceId of ids)
      try {
        requested += await withWorkspace(config.db, workspaceId, (tx) => request(tx, workspaceId));
      } catch (error) {
        // One workspace's failure (rolled back) never stops the others'; the worker sweeps again.
        failed++;
        log.error(
          { area: 'evidence', workspaceId, 'error.type': error instanceof Error ? error.name : 'unknown' },
          'mapping re-map sweep failed for a workspace',
        );
      }
    return { workspaces: ids.length, requested, failed };
  };
}

/**
 * The one-off re-read after a skill classifier change (AIV-P1-182), which the owner runs after the deploy: in each
 * workspace's own transaction (its RLS scope), one `RepositoryRefreshRequested.v1` per candidate and job whose repository
 * was read on an older classifier version. Idempotent: a second run queues nothing new.
 */
export function createRepositoryRereadJob(config: {
  db: Db;
  /** Every workspace's opaque id (the workspaces module's directory). */
  workspaceIds(): Promise<string[]>;
  jobsForCandidate: ApplicationsPort['jobsForCandidate'];
  now?: () => Date;
}): () => Promise<{ workspaces: number; requested: number }> {
  const ports = {
    readStoreFor: repositoryReadStore,
    publishRefreshRequested,
    jobsForCandidate: config.jobsForCandidate,
    now: config.now ?? (() => new Date()),
  };
  return async () => {
    const ids = await config.workspaceIds();
    let requested = 0;
    for (const workspaceId of ids)
      requested += await withWorkspace(config.db, workspaceId, (tx) => queueOutdatedRefreshes(ports, tx, workspaceId));
    return { workspaces: ids.length, requested };
  };
}

/**
 * The one-off clean-up of search vectors whose evidence item is gone (AIV-P1-575), run by the owner after the guarded
 * write is live everywhere: per workspace, in its own transaction under RLS. The vector owners are read before the
 * items, so an item recorded in between is never taken for an orphan. Idempotent; returns counts only.
 */
export function createSearchOrphanCleanup(config: {
  db: Db;
  /** Every workspace's id, whatever its status. */
  workspaceIds(): Promise<string[]>;
}): () => Promise<{ workspaces: number; vectors: number }> {
  return async () => {
    const ids = await config.workspaceIds();
    let vectors = 0;
    for (const workspaceId of ids)
      vectors += await withWorkspace(config.db, workspaceId, async (tx) => {
        const owners = await ownerIdsInTx(tx, workspaceId, SEARCH_OWNER);
        if (!owners.length) return 0;
        const live = new Set(await evidenceStore(tx).existingItemIds(workspaceId, owners));
        const orphans = owners.filter((id) => !live.has(id));
        return removeOwnersInTx(tx, workspaceId, SEARCH_OWNER, orphans);
      });
    return { workspaces: ids.length, vectors };
  };
}

/**
 * The worker job `evidence.github.profile-expand` on the evidence queue (AIV-P1-112): lists a CV's GitHub profile and
 * queues an ordinary repository read for its best few own repositories. An unavailable reader app marks it pending
 * for that reason and reschedules it in 15 minutes. A rate limit reschedules it for just after the
 * reset and settles nothing. The log line carries ids, the number queued and the outcome: never the login or a name.
 */
export function createProfileExpansionHandler(
  config: Pick<RubricReads, 'approvedRubric' | 'jobsForCandidate'> & {
    github: GitHubConfig;
    scheduler: Scheduler;
    now?: () => Date;
  },
): Handler<{ candidateId: string; expansionId: string }> {
  const now = config.now ?? (() => new Date());
  const ports = {
    profileStoreFor: profileExpansionStore,
    github: createGitHub({ now, ...config.github }),
    queueRead: (tx: Tx, workspaceId: string, input: Parameters<typeof queueRepositoryRead>[3]) =>
      queueRepositoryRead(
        { readStoreFor: repositoryReadStore, publishReadRequested, newId: uuidv7, now },
        tx,
        workspaceId,
        input,
      ),
    async wantedSkills(tx: Tx, workspaceId: string, candidateId: string) {
      const wanted = new Set<string>();
      for (const jobId of await config.jobsForCandidate(tx, workspaceId, candidateId)) {
        const rubric = await config.approvedRubric(tx, workspaceId, jobId);
        for (const { skill } of targetSkills(rubric?.competencies ?? [])) wanted.add(canonicalize(skill));
      }
      return wanted;
    },
  };
  return {
    event: GitHubProfileExpandRequestedV1,
    inbox,
    consumer: 'evidence.github.profile-expand',
    holdsWhileCalling: true,
    async handle(tx, payload, envelope) {
      try {
        const result = await expandProfile(ports, tx, envelope.workspaceId, payload.expansionId);
        if (result)
          log.info(
            {
              'evidence.expansion_id': payload.expansionId,
              'evidence.candidate_id': result.candidateId,
              'credalent.evidence.profile_queued': result.queued,
              'credalent.evidence.profile_outcome': result.status,
            },
            'github profile expanded',
          );
      } catch (error) {
        if (error instanceof GitHubAppUnavailable) {
          await profileExpansionStore(tx).markReaderAppUnavailable(envelope.workspaceId, payload.expansionId);
          return rescheduleForReaderApp(
            config.scheduler,
            GitHubProfileExpandRequestedV1,
            envelope,
            payload,
            error,
            now,
          );
        }
        if (!(error instanceof GitHubRateLimited)) throw error;
        await reschedule(config.scheduler, GitHubProfileExpandRequestedV1, envelope, payload, error.resetAt, now);
      }
    },
  };
}

const QUEUED_MESSAGES = {
  repository: ['repository read queued', 'repository read already queued'],
  cv: ['cv parse queued', 'cv parse already queued'],
  link: ['link read queued', 'link read already queued'],
} as const;

/** The three reads a person's arrival and CV can queue, as the system. */
const readQueues = (now: () => Date) => ({
  repository: (tx: Tx, workspaceId: string, input: Parameters<typeof queueRepositoryRead>[3]) =>
    queueRepositoryRead(
      { readStoreFor: repositoryReadStore, publishReadRequested, newId: uuidv7, now },
      tx,
      workspaceId,
      input,
    ),
  link: (tx: Tx, workspaceId: string, input: Parameters<typeof queueLinkRead>[3]) =>
    queueLinkRead(
      { linkStoreFor: linkReadStore, publishLinkReadRequested, newId: uuidv7, now },
      tx,
      workspaceId,
      input,
    ),
  profile: (tx: Tx, workspaceId: string, input: Parameters<typeof queueProfileExpansion>[3]) =>
    queueProfileExpansion(
      { profileStoreFor: profileExpansionStore, publishExpandRequested, newId: uuidv7, now },
      tx,
      workspaceId,
      input,
    ),
});

/**
 * The worker job `evidence.application.released-reads` (AIV-P2-160): queues the reads kept for a held person, once, when
 * a person picks them. The kept rows are removed in the same transaction, so a redelivery finds none.
 */
export function createReleasedReadsHandler(
  config: { now?: () => Date } = {},
): Handler<{ applicationId: string; candidateId: string; jobId: string }> {
  const queues = readQueues(config.now ?? (() => new Date()));
  return {
    event: ApplicationReleasedV1,
    inbox,
    consumer: 'evidence.application.released-reads',
    async handle(tx, { candidateId }, { workspaceId }) {
      await queueKeptReads(queues, tx, workspaceId, candidateId);
    },
  };
}

async function queueKeptReads(queues: ReturnType<typeof readQueues>, tx: Tx, workspaceId: string, candidateId: string) {
  const kept = await keptReadStore(tx).take(workspaceId, candidateId);
  for (const read of kept)
    if (read.kind === 'repository') await queues.repository(tx, workspaceId, read.input);
    else if (read.kind === 'link') await queues.link(tx, workspaceId, read.input);
    else await queues.profile(tx, workspaceId, read.input);
  log.info({ 'evidence.candidate_id': candidateId, queued: kept.length > 0 }, 'kept reads queued');
}

/**
 * What a match run (AIV-P2-021) asks of this module, as the system in the caller's workspace transaction: unauthorised,
 * the run authorised at its start and names only its own people. `requestMapping` is the one way to map a person with no
 * application on the job (`reassess` refuses them).
 */
export function createMatchEvidence(now: () => Date = () => new Date()) {
  const queues = readQueues(now);
  return {
    signatures: evidenceSignatures,
    release: (tx: Tx, workspaceId: string, candidateId: string) => queueKeptReads(queues, tx, workspaceId, candidateId),
    async requestMapping(tx: Tx, workspaceId: string, input: { candidateId: string; jobId: string; runId: string }) {
      const { candidateId, jobId, runId } = input;
      await enqueue(tx, outbox, EvidenceMappingRequestedV1, {
        workspaceId,
        payload: { candidateId, jobId, match: true },
        dedupeKey: `match:${runId}:${candidateId}`,
        occurredAt: now(),
      });
    },
  };
}

/**
 * The worker job `evidence.application.received` on the evidence queue: queues one read per GitHub repository link an
 * arrival or a member's link brings (AIV-P1-076), one link read per other link (AIV-P1-077) and one parse per CV file
 * it carries (AIV-P1-079), as the system in
 * the envelope's workspace. The intake, candidates and files reads come from the worker's composition root, so this
 * module imports none of their internals.
 */
export function createApplicationReceivedHandler(
  config: Pick<ArrivalPorts, 'readArrival' | 'readPerson' | 'readFilePurpose' | 'personHeld'> & { now?: () => Date },
): Handler<{ applicationId: string; sourceId: string }> {
  const ports: ArrivalPorts = {
    ...config,
    readStoreFor: repositoryReadStore,
    publishReadRequested,
    cvStoreFor: cvParseStore,
    publishParseRequested,
    linkStoreFor: linkReadStore,
    publishLinkReadRequested,
    keptStoreFor: keptReadStore,
    newId: uuidv7,
    now: config.now ?? (() => new Date()),
    logRefused: (ids) => log.warn(ids, 'batch not confirmed'),
    logQueued: (kind, { queued, ...ids }) => log.info(ids, QUEUED_MESSAGES[kind][queued ? 0 : 1]),
  };
  return {
    event: ApplicationReceivedV1,
    inbox,
    consumer: 'evidence.application.received',
    handle: (tx, payload, envelope) => queueArrivalReads(ports, tx, envelope.workspaceId, payload.sourceId),
  };
}

/** Who applied to what, read in the worker's transaction (the intake module's `createApplicationReads`). */
export type ApplicationsPort = {
  jobsForCandidate(tx: Tx, workspaceId: string, candidateId: string): Promise<string[]>;
  candidatesForJob(tx: Tx, workspaceId: string, jobId: string): Promise<string[]>;
};

/**
 * The evidence mapping jobs on the evidence queue (AIV-P1-027): `EvidenceRecorded.v1` (the candidate's
 * open jobs), `RubricApproved.v1`, `JobReopened.v1` and `ApplicationReleased.v1` fan out to one
 * `EvidenceMappingRequested.v1` per candidate and job, and `evidence.mapping` maps each, unless the job is closed by
 * then (AIV-P1-747), through `ai` against the job's approved rubric version (`approvedRubric`, the jobs module's `createApprovedRubricReads`). A model failure
 * throws, so the consumer retries with back-off (AIV-P0-015) while the profile shows the assessment as in progress; an
 * answer no retry can fix, or the last delivery, records the failure for "Could not assess" (AIV-P1-165).
 */
export function createEvidenceMappingHandlers(config: {
  ai: AiClient;
  approvedRubric: MappingPorts['approvedRubric'];
  /** The jobs module's `createApprovedRubricReads().rubricGuides`: absent, the mapping prompt has no level guide. */
  rubricGuides?: MappingPorts['rubricGuides'];
  applications: ApplicationsPort;
  /** Whether the job is open (the jobs module's `readJobAsSystem`): new evidence never reaches a closed one (AIV-P1-747). */
  jobOpen(tx: Tx, workspaceId: string, jobId: string): Promise<boolean>;
  /** The candidate's application to the job, or null (the intake module's `readApplicationStageAsSystem`). */
  applicationOf: (
    tx: Tx,
    workspaceId: string,
    candidateId: string,
    jobId: string,
  ) => Promise<{ id: string; receivedAt: Date } | null>;
  readPerson: ReadPerson;
  scheduler: Scheduler;
  /** True once a match run has used its share of today's budget (AIV-P2-021), so applicants keep the rest. */
  matchBudgetSpent?: (workspaceId: string) => Promise<boolean>;
  /** A match run's mapping is waiting out a model outage: assessment's `waitingForModel`. */
  matchWaiting?: (tx: Tx, workspaceId: string, jobId: string, candidateId: string) => Promise<void>;
  now?: () => Date;
}): Handler<unknown>[] {
  const now = config.now ?? (() => new Date());
  const running = new Set<string>();
  const requestMapping = (
    tx: Tx,
    envelope: Envelope,
    candidateId: string,
    jobId: string,
    classifierVersion?: number,
    githubProven?: true,
  ) =>
    enqueue(tx, outbox, EvidenceMappingRequestedV1, {
      workspaceId: envelope.workspaceId,
      payload: {
        candidateId,
        jobId,
        ...(classifierVersion && { classifierVersion }),
        ...(githubProven && { githubProven: true as const }),
      },
      dedupeKey: `mapping:${envelope.id}:${candidateId}:${jobId}`,
      occurredAt: now(),
    });
  // Per candidate: both prompts send the candidate's sources, so both carry the candidate's identifiers.
  const portsFor = (
    { identifiers, named }: Awaited<ReturnType<typeof candidateOf>>,
    classifierVersion: number | undefined,
    githubProven?: true,
    evidenceSignature?: string,
  ): MappingPorts => ({
    storeFor: evidenceStore,
    readStoreFor: repositoryReadStore,
    mappingStoreFor: mappingStore,
    codeReadingStoreFor: codeReadingStore,
    approvedRubric: config.approvedRubric,
    ...(config.rubricGuides && { rubricGuides: config.rubricGuides }),
    mapToCompetencies: async (workspaceId, jobId, competencies, sources) => {
      let uncited = 0;
      // One call per source (AIV-P1-549): another source's wording never reaches this one's grade. One at a time, so a
      // failure stops the run there as the single call did: nothing more is spent, and an outage costs the breaker one
      // source's attempts, not every source's.
      // shortcut: a first check takes one call's time per source, send them together if that wait hurts recruiters.
      // shortcut: each request suggests its checks without seeing the other sources, so one may ask for what another
      // source already shows (rankChanges keeps the first per competency), settle them in code if recruiters see it.
      const answers = [];
      for (const request of mapToCompetencyRequests(competencies, sources))
        answers.push(
          await config.ai.generateStructured({
            ...request,
            workspaceId,
            jobId,
            identifiers,
            onDropped: (count) => (uncited += count),
          }),
        );
      // Quotes come back as the stored text; a limit or a check the model wrote may carry the placeholder.
      return {
        ...named({ links: answers.flatMap((a) => a.links), changes: answers.flatMap((a) => a.changes) }),
        uncited,
      };
    },
    compareExcerpts: async (workspaceId, sources, pairs) => {
      try {
        const answer = await config.ai.generateStructured({
          ...compareExcerptsRequest(sources, pairs),
          workspaceId,
          identifiers,
        });
        return flaggedPairs(answer, pairs);
      } catch (error) {
        // A rejected answer stores no contradiction and is counted (logMapped); an outage still throws and retries.
        if (
          error instanceof ContentFiltered ||
          error instanceof InvalidCitation ||
          error instanceof SchemaMismatch ||
          error instanceof UncitedOutput ||
          error instanceof SourceTooLong
        )
          return null;
        throw error;
      }
    },
    portalScope: (tx, workspaceId, candidateId, jobId) =>
      portalSubmissionStore(tx).scope(workspaceId, candidateId, jobId),
    promptVersion: MAP_TO_COMPETENCY_VERSION,
    model: modelOf('evidence.mapToCompetency'),
    hash: hashToken,
    publishMapped: async (tx, run, { dropsUnmatched, narrowedReferences, heldReadings }) => {
      const application = await config.applicationOf(tx, run.workspaceId, run.candidateId, run.jobId);
      // No run for them since they applied, before this one: `run.createdAt` is this run's time also when it publishes an
      // earlier run's result again, so that stored run is seen as earlier.
      const firstCheck =
        application &&
        !(await hasMappingRun(tx, run.workspaceId, run.candidateId, run.jobId, {
          since: application.receivedAt,
          before: run.createdAt,
        }));
      await enqueue(tx, outbox, EvidenceMappedV1, {
        workspaceId: run.workspaceId,
        payload: {
          ...(application && { applicationId: application.id, firstCheck: firstCheck === true }),
          candidateId: run.candidateId,
          jobId: run.jobId,
          rubricVersionId: run.rubricVersionId,
          mappingId: run.id,
          ...(classifierVersion && { classifierVersion }),
          ...(githubProven && { githubProven: true as const }),
          ...(dropsUnmatched && { unmatchedAuthorship: true as const }),
          ...(narrowedReferences && { narrowedReferences: true as const }),
          ...(heldReadings && { heldReadings: true as const }),
          ...(evidenceSignature && { evidenceSignature }),
        },
        // A run that changed nothing publishes the newest run again (AIV-P1-260), so the key names this attempt too.
        dedupeKey: `mapped:${run.id}:${uuidv7()}`,
        occurredAt: run.createdAt,
      });
    },
    logMapped: ({ discarded, compared, capped, ...counts }) =>
      log.info(
        {
          'credalent.evidence.mapping_id': counts.mappingId,
          'credalent.evidence.links': counts.links,
          'credalent.evidence.gaps': counts.gaps,
          'credalent.evidence.contradictions': counts.contradictions,
          'credalent.evidence.uncited_changes': counts.uncitedChanges,
          'credalent.evidence.uncited_links': counts.uncitedLinks,
          'credalent.evidence.too_long': counts.tooLong,
          'credalent.evidence.sources_reused': counts.reused,
          'credalent.evidence.compared.sent': compared.sent,
          'credalent.evidence.compared.flagged': compared.flagged,
          'credalent.evidence.compared.rejected': compared.rejected,
          ...Object.fromEntries(Object.entries(discarded).map(([k, v]) => [`credalent.evidence.discarded.${k}`, v])),
          'credalent.evidence.capped.claim_above_supporting': capped,
        },
        'evidence mapped',
      ),
    newId: uuidv7,
    now,
  });
  return [
    {
      event: EvidenceRecordedV1,
      inbox,
      consumer: 'evidence.mapping.recorded',
      async handle(tx, { candidateId, classifierVersion, githubProven }, envelope) {
        for (const jobId of await config.applications.jobsForCandidate(tx, envelope.workspaceId, candidateId))
          // SAFETY: a closed job's scores stay as they were; `JobReopened.v1` below maps what it missed.
          if (await config.jobOpen(tx, envelope.workspaceId, jobId))
            await requestMapping(tx, envelope, candidateId, jobId, classifierVersion, githubProven);
      },
    } satisfies Handler<{
      candidateId: string;
      sourceId: string;
      itemIds: string[];
      classifierVersion?: number | undefined;
      githubProven?: true | undefined;
    }>,
    {
      event: RubricApprovedV1,
      inbox,
      consumer: 'evidence.mapping.rubric-approved',
      async handle(tx, { jobId }, envelope) {
        for (const candidateId of await config.applications.candidatesForJob(tx, envelope.workspaceId, jobId))
          await requestMapping(tx, envelope, candidateId, jobId);
      },
    } satisfies Handler<{ jobId: string; rubricVersionId: string; supersededVersionId: string | null }>,
    {
      event: JobReopenedV1,
      inbox,
      consumer: 'evidence.mapping.job-reopened',
      // Everyone, not only those with newer evidence: a merge moves older evidence, and unchanged sources cost no model call.
      // shortcut: the requests carry no `classifierVersion` or `githubProven`, so a score that changes for either while the
      // job was closed is audited with the default reason; keep what was missed per job if the score history must say why.
      async handle(tx, { jobId }, envelope) {
        // Closed again before this was delivered: the next reopening asks.
        if (!(await config.jobOpen(tx, envelope.workspaceId, jobId))) return;
        for (const candidateId of await config.applications.candidatesForJob(tx, envelope.workspaceId, jobId))
          await requestMapping(tx, envelope, candidateId, jobId);
      },
    } satisfies Handler<{ jobId: string }>,
    {
      event: ApplicationReleasedV1,
      inbox,
      consumer: 'evidence.mapping.released',
      handle: (tx, { candidateId, jobId }, envelope) => requestMapping(tx, envelope, candidateId, jobId),
    } satisfies Handler<{ applicationId: string; candidateId: string; jobId: string }>,
    {
      event: EvidenceMappingRequestedV1,
      inbox,
      consumer: 'evidence.mapping',
      async run(steps, payload, envelope, delivery) {
        const { candidateId, jobId, classifierVersion, githubProven, match } = payload;
        let evidenceSignature: string | undefined;
        // The run waiting for this mapping is told it will not come; in `step`'s transaction.
        const noMapping = (step: Steps['read'], reason: 'budget' | 'failed') =>
          step((own) =>
            enqueue(own, outbox, EvidenceMappingFailedV1, {
              workspaceId: envelope.workspaceId,
              payload: { candidateId, jobId, reason, ...(evidenceSignature && { evidenceSignature }) },
              dedupeKey: `mapping-failed:${envelope.id}`,
              occurredAt: now(),
            }),
          );
        // This request again later, with its own time, so a newer run still serves it.
        const lookAgain = (afterMs: number) =>
          config.scheduler.schedule(
            EVIDENCE_QUEUE,
            newEnvelope(EvidenceMappingRequestedV1, {
              workspaceId: envelope.workspaceId,
              payload,
              occurredAt: new Date(envelope.occurredAt),
            }),
            new Date(now().getTime() + afterMs),
          );
        // SAFETY: checked where the work runs: a request can be held back for days (the daily budget, for one), and would
        // then score evidence recorded after the close. `JobReopened.v1` asks again, so nothing is lost. A match run is
        // answered before the signature is read, so the person is due again rather than "could not be read".
        // shortcut: a mapping already with the model when the job closes, or mapped and not yet scored, still finishes
        // (minutes); check again in its write transaction if a closed job's score is ever seen to change that way.
        if (!(await steps.read((tx) => config.jobOpen(tx, envelope.workspaceId, jobId)))) {
          log.info({ 'outbox.event_id': envelope.id }, 'evidence not mapped: the job is closed');
          if (match) await noMapping(steps.write, 'failed');
          return;
        }
        if (match) {
          const state = await steps.read(async (tx) => ({
            pending: await readsPending(tx, envelope.workspaceId, candidateId),
            signature: (await evidenceSignatures(tx, envelope.workspaceId, [candidateId])).get(candidateId),
          }));
          // A held person's reads were only just released (AIV-P2-160): they are checked on all of it, not the CV alone.
          // shortcut: after half an hour of reads not landing (GitHub's limit, an integration off) they are checked on
          // what there is, and are due again once the rest arrives.
          if (state.pending && now().getTime() - new Date(envelope.occurredAt).getTime() < MATCH_READ_GIVE_UP_MS) {
            await lookAgain(MATCH_READ_WAIT_MS);
            return;
          }
          evidenceSignature = state.signature;
          // Nothing readable: said so, never scored 0.
          if (!evidenceSignature) return noMapping(steps.write, 'failed');
          if (await config.matchBudgetSpent?.(envelope.workspaceId)) return noMapping(steps.write, 'budget');
        }
        // AIV-P1-184: a run that started after this request already mapped what it asked for: no model call. A request
        // for a classifier re-read always runs, so its score change is audited with why (AIV-P1-182).
        const { newest, candidate } = await steps.read(async (tx) => ({
          newest: await mappingStore(tx).newest(envelope.workspaceId, candidateId, jobId),
          candidate: await candidateOf(config.readPerson, tx, envelope.workspaceId, candidateId),
        }));
        // A match run waits for an answer, and unchanged sources cost no model call.
        if (
          !match &&
          !classifierVersion &&
          !githubProven &&
          servedBy(new Date(envelope.occurredAt), newest?.createdAt ?? null)
        ) {
          log.info({ 'outbox.event_id': envelope.id }, 'evidence mapping coalesced into a newer run');
          return;
        }
        let run;
        const key = `${envelope.workspaceId}:${candidateId}:${jobId}`;
        try {
          // shortcut: one run per candidate and job at a time is enforced in this process (the worker has one replica,
          // worker.bicep), since a transaction lock cannot be held across the model calls; with more replicas two runs
          // may both call the model, and the one that stores second finds the newest run changed and is rescheduled.
          if (running.has(key)) throw new MappingBusy();
          running.add(key);
          try {
            run = await mapEvidence(
              portsFor(candidate, classifierVersion, githubProven, evidenceSignature),
              steps,
              envelope.workspaceId,
              candidateId,
              jobId,
            );
          } finally {
            running.delete(key);
          }
        } catch (error) {
          if (error instanceof MappingBusy) {
            // Not a retry: the delivery budget would dead-letter the newest run behind a long model call. It keeps its
            // request time, so the run in flight (or the one after it) serves it and it makes no model call of its own.
            await lookAgain(MAPPING_BUSY_DELAY_MS);
            log.info({ 'outbox.event_id': envelope.id }, 'evidence mapping rescheduled behind a run in flight');
            return;
          }
          // A run stops instead of trying again tomorrow (AIV-P2-021), and records nothing on someone not on the job.
          if (match) {
            if (error instanceof BudgetExceeded) return noMapping(steps.write, 'budget');
            // The run must not read as stalled while this message waits for the model (AIV-P1-424).
            if (isModelOutage(error) && !(delivery?.last ?? true))
              await steps.read(async (own) => config.matchWaiting?.(own, envelope.workspaceId, jobId, candidateId));
            if (permanent(error) || (delivery?.last ?? true)) await noMapping(steps.read, 'failed');
            if (permanent(error)) throw new PermanentFailure(error.name);
            throw error;
          }
          if (error instanceof BudgetExceeded) {
            // Someone not assessed yet reads as "could not assess", with "Try again", until the run tomorrow (AIV-P2-160).
            if (!newest)
              await steps.read((own) =>
                mappingStore(own).fail(envelope.workspaceId, candidateId, jobId, now(), 'budget'),
              );
            return rescheduleForBudget(
              config.scheduler,
              EvidenceMappingRequestedV1,
              envelope.workspaceId,
              payload,
              now,
            );
          }
          // Dead-lettered now or on this last delivery: "Could not assess" with "Try again", or for a content-filter
          // refusal "Not assessed automatically" with none (AIV-P1-167), written in a transaction of its own, which does
          // not claim the message (AIV-P1-165). It holds no lock the delivery holds: a run that maps deletes the row as
          // its last write, after which nothing in mapEvidence can throw.
          if (permanent(error) || (delivery?.last ?? true))
            await steps.read((own) =>
              mappingStore(own).fail(
                envelope.workspaceId,
                candidateId,
                jobId,
                now(),
                error instanceof ContentFiltered ? 'refused' : 'failed',
              ),
            );
          if (permanent(error)) throw new PermanentFailure(error.name);
          throw error;
        }
        if (!run) {
          log.info({ 'outbox.event_id': envelope.id }, 'evidence not mapped: the job has no approved rubric');
          if (match) await noMapping(steps.write, 'failed');
        }
      },
    } satisfies Handler<{
      candidateId: string;
      jobId: string;
      classifierVersion?: number | undefined;
      githubProven?: true | undefined;
      match?: true | undefined;
    }>,
  ];
}

/**
 * The worker job `evidence.search.index` on `EvidenceRecorded.v1` (AIV-P1-162): indexes the recorded items for the
 * top-bar search, in a delivery of its own after the source's transaction committed. `@credalent/ai` redacts the
 * candidate's name, emails, phones and protected traits before anything is embedded. A model failure (AiUnavailable)
 * throws, so the consumer backs off and redelivers while search serves the vectors it has; a spent daily AI budget
 * ends the job unindexed (a new EvidenceRecorded.v1 for the source, or a backfill, indexes it). Logs ids and a
 * count only.
 */
export function createEvidenceSearchHandler(config: {
  db: Db;
  ai: Pick<AiClient, 'embed'>;
  readPerson: ReadPerson;
  now?: () => Date;
}): Handler<{
  candidateId: string;
  sourceId: string;
  itemIds: string[];
  classifierVersion?: number | undefined;
  githubProven?: true | undefined;
}> {
  const index = createSearchIndex({ db: config.db, ai: config.ai, now: config.now ?? (() => new Date()) });
  const ports = {
    storeFor: evidenceStore,
    // shortcut: an applicant with no name yet gets nothing indexed, since a name we do not know cannot be redacted; nothing
    // indexes their earlier items once a CV names them. Re-index on naming (a backfill) if recruiters miss it.
    identifiers: async (tx: Tx, workspaceId: string, candidateId: string) => {
      const person = await config.readPerson(tx, workspaceId, candidateId);
      if (!person || person.unnamed) return undefined;
      const cvNames = await cvNamesAsSystem(tx, workspaceId, [{ id: candidateId, name: person.displayName }]);
      return identifiersOfPerson(person, cvNames).identifiers;
    },
    indexDocument: index.indexDocument,
    holdItem: (tx: Tx, workspaceId: string, itemId: string) => mappingStore(tx).holdItems(workspaceId, [itemId]),
  };
  return {
    event: EvidenceRecordedV1,
    inbox,
    consumer: 'evidence.search.index',
    async run(steps, { itemIds }, envelope) {
      let indexed: number;
      try {
        indexed = await indexEvidence(ports, steps.read, envelope.workspaceId, itemIds);
      } catch (error) {
        if (!(error instanceof BudgetExceeded)) throw error;
        return log.info({ 'outbox.event_id': envelope.id }, 'evidence not indexed for search: AI budget spent');
      }
      log.info(
        { 'outbox.event_id': envelope.id, 'credalent.evidence.indexed': indexed },
        'evidence indexed for search',
      );
    },
  };
}

/**
 * Runs one read in its span. Any failure on the last delivery is written as `failed` in its own transaction (AIV-P1-172:
 * not only a transient one), since the delivery's rolls back on the rethrow; before that the read stays pending
 * ("Reading the CV…", no retry offered, AIV-P1-134) while the consumer backs off and redelivers, and the last delivery
 * dead-letters. Logged with the source id, the error's type and the service's HTTP status only.
 */
const tracedRead = (
  steps: Steps,
  name: string,
  sourceId: string,
  run: () => Promise<{ notes: number } | null>,
  fail: (own: Tx) => Promise<unknown>,
  last: boolean,
) =>
  withSpan(name, async () => {
    let result: { notes: number } | null;
    try {
      result = await run();
    } catch (error) {
      // A thrown read is a failed one, on every delivery, for the parse failure rate (AIV-P1-125).
      parseOutcome('failed');
      const status = (error as { status?: unknown }).status;
      const fields = {
        'evidence.source_id': sourceId,
        'error.type': error instanceof Error ? error.name : 'unknown',
        ...(typeof status === 'number' && { 'http.response.status_code': status }),
      };
      if (!last) {
        log.warn(fields, `${name} failed, will retry`);
        throw error;
      }
      // The delivery holds no transaction here (AIV-P1-422): the write that failed rolled back, so this waits for no
      // lock of its own. A database error storing the claims is logged; the read then stays pending and reads as
      // failed after PARSE_GIVE_UP_MS.
      await steps
        .read(fail)
        .catch((failed: unknown) =>
          log.warn(
            { ...fields, 'error.type': failed instanceof Error ? failed.name : 'unknown' },
            `${name} not marked failed`,
          ),
        );
      log.warn(fields, `${name} failed`);
      throw error;
    }
    // SAFETY: the count only; a note's reason and excerpt quote the source and stay in the database (AGENTS.md 1.2).
    if (result) annotateSpan({ 'credalent.evidence.unusual_count': result.notes });
  });

/**
 * The worker jobs that read uploaded files, on the evidence queue: `evidence.cv.parse` (CvParseRequested.v1),
 * `evidence.document.read` (DocumentReadRequested.v1, AIV-P1-028), and on FileClean.v1 the CV parses and document reads
 * that were waiting for that file's malware scan; FileRejected.v1 marks them unreadable. Each span carries the number of
 * "Unusual content in this source" notes and nothing else (AGENTS.md 1.2).
 */
export function createFileReadHandlers(config: {
  documentIntelligence: DocumentIntelligenceConfig;
  ai: Pick<AiClient, 'generateStructured'>;
  /** A document read keeps the file in its transaction; the CV parse reads it with `fetchCleanFile`, outside one. */
  readCleanFile: ParsePorts['readCleanFile'];
  fetchCleanFile: ParsePorts['fetchCleanFile'];
  recordContact: ParsePorts['recordContact'];
  readPerson: ReadPerson;
  /** The candidates module's `nameUnnamedPerson`: false when the person already has a name. */
  namePerson(tx: Tx, workspaceId: string, personId: string, name: string): Promise<boolean>;
  audit: Pick<AuditContract, 'record'>;
  /** A parse that hits the daily AI budget is scheduled for 00:05 UTC the next day. */
  scheduler: Scheduler;
  /** Intake's `readPersonHeldAsSystem`: a held person's repository, links and profiles are kept, not read (AIV-P2-160). */
  personHeld: HoldPorts['personHeld'];
  now?: () => Date;
}): Handler<unknown>[] {
  const now = config.now ?? (() => new Date());
  const hold = { keptStoreFor: keptReadStore, personHeld: config.personHeld, now };
  const ports: ParsePorts & ReadPorts = {
    storeFor: evidenceStore,
    cvStoreFor: cvParseStore,
    documentStoreFor: documentReadStore,
    publishRecorded,
    readCleanFile: config.readCleanFile,
    fetchCleanFile: config.fetchCleanFile,
    personHeld: config.personHeld,
    recordContact: config.recordContact,
    queueRead: (tx, workspaceId, input) =>
      readOrKeep(hold, tx, workspaceId, { kind: 'repository', input }, () =>
        readQueues(now).repository(tx, workspaceId, input),
      ),
    queueLink: (tx, workspaceId, input) =>
      readOrKeep(hold, tx, workspaceId, { kind: 'link', input }, () => readQueues(now).link(tx, workspaceId, input)),
    queueProfile: (tx, workspaceId, input) =>
      readOrKeep(hold, tx, workspaceId, { kind: 'profile', input }, () =>
        readQueues(now).profile(tx, workspaceId, input),
      ),
    documentIntelligence: createDocumentIntelligence(config.documentIntelligence),
    readLocally,
    sha256: (data) => createHash('sha256').update(data).digest('hex'),
    readLinks: readDocumentLinks,
    // Every stored CV claim is the CV's own text at its citation's offsets (a word a line end broke is closed), so no placeholder reaches a recruiter.
    extract: async (workspaceId, _candidateId, sourceId, text, names, applicant) =>
      config.ai.generateStructured({
        ...parseCvRequest([{ id: sourceId, kind: 'cv', text }]),
        workspaceId,
        identifiers: identifiersOfPerson(applicant, names).identifiers,
      }),
    readPerson: config.readPerson,
    nameApplicant: async (tx, workspaceId, candidateId, name) => {
      if (!(await config.namePerson(tx, workspaceId, candidateId, name))) return;
      await config.audit.record(
        { tx, workspaceId, actor: { type: 'system' } },
        { action: 'candidate.renamed', subject: { type: 'candidate', id: candidateId }, note: 'Named from the CV' },
      );
    },
    logFlagged,
    sha1,
    newId: uuidv7,
    now,
  };
  // `last` defaults to true: a direct call outside the consumer is its own last delivery.
  const parse = (steps: Steps, workspaceId: string, sourceId: string, last = true) =>
    tracedRead(
      steps,
      'evidence cv parse',
      sourceId,
      async () => {
        const result = await parseCv(ports, steps, workspaceId, sourceId).catch(async (error: unknown) => {
          // Tried again in 15 minutes (AIV-P1-424): asked again as of then, so it never reads as stuck or failed meanwhile,
          // whatever the limit, and "Try again" queues no second parse (AIV-P1-705).
          if (isModelOutage(error) && !last)
            await steps.read((tx) =>
              cvParseStore(tx).waitingForModel(workspaceId, sourceId, new Date(now().getTime() + MODEL_RETRY_MS)),
            );
          throw error;
        });
        if (result?.status === 'waiting')
          await rescheduleForBudget(
            config.scheduler,
            CvParseRequestedV1,
            workspaceId,
            { candidateId: result.candidateId, sourceId },
            now,
          );
        return result;
      },
      (own) => cvParseStore(own).finish(workspaceId, sourceId, 'failed'),
      last,
    );
  // shortcut: a document read still runs Document Intelligence inside its write transaction (the ticket moves the CV
  // parse first); split it as `parseCv` is when document reads hold a connection too long.
  const read = (steps: Steps, workspaceId: string, sourceId: string, last = true) =>
    tracedRead(
      steps,
      'evidence document read',
      sourceId,
      () => steps.write((tx) => readDocument(ports, tx, workspaceId, sourceId)),
      (own) => documentReadStore(own).finish(workspaceId, sourceId, 'failed'),
      last,
    );
  const cvRequested: Handler<{ candidateId: string; sourceId: string }> = {
    event: CvParseRequestedV1,
    inbox,
    consumer: 'evidence.cv.parse',
    run: (steps, payload, envelope, delivery) => parse(steps, envelope.workspaceId, payload.sourceId, delivery?.last),
  };
  const documentRequested: Handler<{ candidateId: string; sourceId: string }> = {
    event: DocumentReadRequestedV1,
    inbox,
    consumer: 'evidence.document.read',
    holdsWhileCalling: true,
    run: (steps, payload, envelope, delivery) => read(steps, envelope.workspaceId, payload.sourceId, delivery?.last),
  };
  // FileClean.v1 has two jobs, as a CV parse holds no connection while it calls outside and a document read does
  // (AIV-P1-552). Each read stores its own result as it ends; the consumer claims the message when the job returns, so a
  // failure partway redelivers it and the reads still pending run again.
  // Neither keeps the old single job's name, `evidence.file_clean`: a worker from before the split would take its claim
  // for both jobs and complete the message with the document unread. A message that job finished may run here once more,
  // which reads only what is still pending or failed.
  const cleanCvs: Handler<{ fileId: string }> = {
    event: FileCleanV1,
    inbox,
    consumer: 'evidence.file_clean.cvs',
    async run(steps, payload, { workspaceId }, delivery) {
      const each = { read: steps.read, write: steps.read };
      for (const sourceId of await steps.read((tx) => cvParseStore(tx).pendingForFile(workspaceId, payload.fileId)))
        await parse(each, workspaceId, sourceId, delivery?.last);
    },
  };
  const cleanDocuments: Handler<{ fileId: string }> = {
    event: FileCleanV1,
    inbox,
    consumer: 'evidence.file_clean.documents',
    holdsWhileCalling: true,
    async run(steps, payload, { workspaceId }, delivery) {
      const each = { read: steps.read, write: steps.read };
      for (const sourceId of await steps.read((tx) =>
        documentReadStore(tx).pendingForFile(workspaceId, payload.fileId),
      ))
        await read(each, workspaceId, sourceId, delivery?.last);
    },
  };
  const rejected: Handler<{ fileId: string; reason: 'infected' | 'rejected' }> = {
    event: FileRejectedV1,
    inbox,
    consumer: 'evidence.file_rejected',
    async handle(tx, payload, envelope) {
      const { workspaceId } = envelope;
      const cvs = cvParseStore(tx);
      for (const sourceId of await cvs.pendingForFile(workspaceId, payload.fileId))
        await cvs.finish(workspaceId, sourceId, 'unreadable');
      const documents = documentReadStore(tx);
      for (const sourceId of await documents.pendingForFile(workspaceId, payload.fileId))
        await documents.finish(workspaceId, sourceId, 'unreadable');
    },
  };
  return [cvRequested, documentRequested, cleanCvs, cleanDocuments, rejected] as Handler<unknown>[];
}

/**
 * The worker job `evidence.link.read` on the evidence queue (AIV-P1-077): fetches a shipped-product or write-up link
 * behind the SSRF guard (`fetchPage`, by default `createLinkFetcher()`), stores the page as one Candidate-submitted
 * item. The span carries the number of "Unusual content in this source" notes and nothing else: no URL, host, title or
 * page text (AGENTS.md 1.2). Nothing here is transient (an unreachable link is `not_reachable`), so a failure rolls the
 * delivery back and the consumer retries it.
 */
export function createLinkReadHandler(config: {
  fetchPage?: FetchPage;
  now?: () => Date;
}): Handler<{ candidateId: string; sourceId: string }> {
  const ports = {
    storeFor: evidenceStore,
    cvStoreFor: cvParseStore,
    linkStoreFor: linkReadStore,
    publishRecorded,
    fetchPage: config.fetchPage ?? createLinkFetcher(),
    logFlagged,
    sha1,
    newId: uuidv7,
    now: config.now ?? (() => new Date()),
  };
  return {
    event: LinkReadRequestedV1,
    inbox,
    consumer: 'evidence.link.read',
    holdsWhileCalling: true,
    handle: (tx, { sourceId }, { workspaceId }) =>
      withSpan('evidence link read', async () => {
        const result = await readLink(ports, tx, workspaceId, sourceId);
        if (!result) return;
        // SAFETY: the count only, as for file reads (AGENTS.md 1.2).
        annotateSpan({ 'credalent.evidence.unusual_count': result.notes });
        // SAFETY: the source id, the outcome (a listed word) and the byte count only: never the link or the page.
        log.info(
          {
            'evidence.source_id': sourceId,
            'credalent.evidence.link_outcome': result.failure ?? 'read',
            'credalent.evidence.link_bytes': result.bytes,
          },
          'link read',
        );
      }),
  };
}

/**
 * The code reading jobs on the evidence queue (AIV-P1-194), only for jobs a person marked as needing it: a recorded
 * repository read, the reading being turned on, or the job being reopened (AIV-P1-747) asks `evidence.code-reading` once per candidate and job.
 */
export function createCodeReadingHandlers(config: {
  ai: Pick<AiClient, 'generateStructured'>;
  github: GitHubConfig;
  /** The jobs module's `readCodeReadingOnAsSystem`. */
  readingOn: (tx: Tx, workspaceId: string, jobId: string) => Promise<boolean>;
  rubricGuides: NonNullable<MappingPorts['rubricGuides']>;
  approvedRubric: ApprovedRubricPort;
  applications: ApplicationsPort;
  /** Whether the job is open (the jobs module's `readJobAsSystem`): as the mapping handlers' (AIV-P1-747). */
  jobOpen(tx: Tx, workspaceId: string, jobId: string): Promise<boolean>;
  readPerson: ReadPerson;
  scheduler: Scheduler;
  now?: () => Date;
}): Handler<unknown>[] {
  const now = config.now ?? (() => new Date());
  const github = createGitHub({ now, ...config.github });
  const request = (tx: Tx, envelope: Envelope, candidateId: string, jobId: string) =>
    enqueue(tx, outbox, EvidenceCodeReadingRequestedV1, {
      workspaceId: envelope.workspaceId,
      payload: { candidateId, jobId },
      dedupeKey: `code-reading:${envelope.id}:${candidateId}:${jobId}`,
      occurredAt: now(),
    });
  // shortcut: one run per candidate and job at a time is held in this process, as mapping's is (one worker replica).
  const running = new Set<string>();
  const portsFor = (
    envelope: Envelope,
    { identifiers, named }: Awaited<ReturnType<typeof candidateOf>>,
  ): CodeReadingPorts => ({
    identifiers,
    storeFor: codeReadingStore,
    readStoreFor: repositoryReadStore,
    github,
    async asks(tx, workspaceId, jobId) {
      // SAFETY: a reading that waited (GitHub's limit, the budget) stores nothing on a job closed since; reopening asks again.
      if (!(await config.jobOpen(tx, workspaceId, jobId))) return [];
      if (!(await config.readingOn(tx, workspaceId, jobId))) return [];
      const rubric = await config.approvedRubric(tx, workspaceId, jobId);
      if (!rubric) return [];
      const guides = await config.rubricGuides(tx, workspaceId, jobId);
      return rubric.competencies.flatMap(({ id, name }) => {
        const anchors = guides.get(id)?.anchors;
        return anchors ? [{ id, name, anchors }] : [];
      });
    },
    read: async (workspaceId, jobId, input) =>
      named(await config.ai.generateStructured({ ...readCodeRequest(input), workspaceId, jobId, identifiers })),
    requestMapping: (tx, workspaceId, candidateId, jobId) =>
      enqueue(tx, outbox, EvidenceMappingRequestedV1, {
        workspaceId,
        payload: { candidateId, jobId },
        // One per stored reading: each changes a link.
        dedupeKey: `mapping:code-reading:${envelope.id}:${candidateId}:${jobId}:${uuidv7()}`,
        occurredAt: now(),
      }),
    promptVersion: READ_CODE_VERSION,
    model: modelOf('evidence.readCode'),
    newId: uuidv7,
    now,
  });
  return [
    {
      event: EvidenceRecordedV1,
      inbox,
      consumer: 'evidence.code-reading.recorded',
      async handle(tx, { candidateId }, envelope) {
        for (const jobId of await config.applications.jobsForCandidate(tx, envelope.workspaceId, candidateId))
          if (
            (await config.jobOpen(tx, envelope.workspaceId, jobId)) &&
            (await config.readingOn(tx, envelope.workspaceId, jobId))
          )
            await request(tx, envelope, candidateId, jobId);
      },
    } satisfies Handler<{ candidateId: string; sourceId: string; itemIds: string[] }>,
    {
      event: JobCodeReadingOnV1,
      inbox,
      consumer: 'evidence.code-reading.turned-on',
      async handle(tx, { jobId }, envelope) {
        for (const candidateId of await config.applications.candidatesForJob(tx, envelope.workspaceId, jobId))
          await request(tx, envelope, candidateId, jobId);
      },
    } satisfies Handler<{ jobId: string }>,
    {
      event: JobReopenedV1,
      inbox,
      consumer: 'evidence.code-reading.job-reopened',
      async handle(tx, { jobId }, envelope) {
        if (!(await config.jobOpen(tx, envelope.workspaceId, jobId))) return;
        if (!(await config.readingOn(tx, envelope.workspaceId, jobId))) return;
        for (const candidateId of await config.applications.candidatesForJob(tx, envelope.workspaceId, jobId))
          await request(tx, envelope, candidateId, jobId);
      },
    } satisfies Handler<{ jobId: string }>,
    {
      event: EvidenceCodeReadingRequestedV1,
      inbox,
      consumer: 'evidence.code-reading',
      async run(steps, payload, envelope, delivery) {
        const { candidateId, jobId } = payload;
        const person = await steps.read((tx) => candidateOf(config.readPerson, tx, envelope.workspaceId, candidateId));
        const key = `${envelope.workspaceId}:${candidateId}:${jobId}`;
        // Behind a run in flight: asked again after it, when what it read is settled and costs nothing.
        if (running.has(key)) {
          await config.scheduler.schedule(
            EVIDENCE_QUEUE,
            newEnvelope(EvidenceCodeReadingRequestedV1, {
              workspaceId: envelope.workspaceId,
              payload,
              occurredAt: now(),
            }),
            new Date(now().getTime() + MAPPING_BUSY_DELAY_MS),
          );
          return;
        }
        running.add(key);
        let result: { budgetSpent: boolean };
        try {
          result = await readCandidateCode(
            portsFor(envelope, person),
            steps,
            envelope.workspaceId,
            candidateId,
            jobId,
            delivery?.last === true,
          );
        } catch (error) {
          if (error instanceof GitHubAppUnavailable)
            return rescheduleForReaderApp(
              config.scheduler,
              EvidenceCodeReadingRequestedV1,
              envelope,
              payload,
              error,
              now,
            );
          if (!(error instanceof GitHubRateLimited)) throw error;
          return reschedule(config.scheduler, EvidenceCodeReadingRequestedV1, envelope, payload, error.resetAt, now);
        } finally {
          running.delete(key);
        }
        if (result.budgetSpent)
          await rescheduleForBudget(
            config.scheduler,
            EvidenceCodeReadingRequestedV1,
            envelope.workspaceId,
            payload,
            now,
          );
      },
    } satisfies Handler<{ candidateId: string; jobId: string }>,
  ];
}

/** For the operator console's System health (AIV-P5-023): each workspace in its own transaction, numbers only. */
export function createEvidenceBacklog(db: Db): EvidenceBacklog {
  return {
    countsFor: (workspaceId, window) => withWorkspace(db, workspaceId, (tx) => backlogCounts(tx, workspaceId, window)),
  };
}
