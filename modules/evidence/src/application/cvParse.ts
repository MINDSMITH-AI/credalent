import { assertJobOpen } from '@credalent/jobs';
import {
  BudgetExceeded,
  ContentFiltered,
  detectUnusualContent,
  InvalidCitation,
  PARSE_CV_VERSION,
  SchemaMismatch,
  SourceTooLong,
  UncitedOutput,
} from '@credalent/ai';
import type { Tx } from '@credalent/db';
import type { Steps } from '@credalent/db/consumer';
import { annotateSpan, log, type ListedValue } from '@credalent/observability';
import { JOB_SCOPED_ROLES, type WorkspaceContext } from '@credalent/workspaces';
import {
  CV_LABEL,
  cvClaims,
  hiddenText,
  looksLike,
  nameFromCv,
  namesFromCv,
  mergeNotes,
  newClaims,
  pageSpan,
  type CvExtraction,
  type CvLayout,
  type CvParseStatus,
  type KeptRead,
  PARSE_GIVE_UP_MS,
  type SourceNote,
} from '../domain/cv.ts';
import { linksInCv, type CvLink } from '../domain/cvLinks.ts';
import { EvidenceError, type EvidenceItem, type EvidenceSource } from '../domain/evidence.ts';
import { LINK_LABEL, type LinkVia } from '../domain/link.ts';
import type { MappingFailureReason } from '../domain/mapping.ts';
import type { Ports } from './evidence.ts';
import { candidateAccess } from './reach.ts';
import type { HoldPorts } from './keptReads.ts';
import type { MappingStore } from './mapping.ts';
import type { queueProfileExpansion } from './profileExpansion.ts';
import type { RequestLinkReadInput } from './linkRead.ts';
import type { RequestRepositoryReadInput } from './repositoryRead.ts';

/** Document Intelligence says the file is not a document it can read (a corrupt or unsupported file). */
export class DocumentUnreadable extends Error {
  override name = 'DocumentUnreadable';
  constructor() {
    super('Document Intelligence could not read the file');
  }
}

/** Document Intelligence timed out, refused the token (401, 403), was throttled or failed (5xx); worth another attempt. */
export class DocumentIntelligenceUnavailable extends Error {
  override name = 'DocumentIntelligenceUnavailable';
  /** The HTTP status when the service answered one; logged, never the service's message. */
  readonly status: number | undefined;
  constructor(reason: string, status?: number) {
    super(`Document Intelligence unavailable: ${reason}`);
    this.status = status;
  }
}

/** Azure AI Document Intelligence's layout model; the adapter zod-checks every answer. */
export type DocumentIntelligencePort = {
  /** Throws DocumentUnreadable or DocumentIntelligenceUnavailable. */
  /** `photoOfPage`: an image is a photo of a CV, so its font colours are asked for too, at the add-on's price. */
  analyze(data: Buffer, contentType: string, photoOfPage?: boolean): Promise<CvLayout>;
};

/** Raise the number when a reader, `CvLayout` or a link rule changes: a file read before then is read again. */
const READ_VERSION = `${PARSE_CV_VERSION}/1`;

export type CvParse = {
  workspaceId: string;
  sourceId: string;
  candidateId: string;
  status: CvParseStatus;
  reread: boolean;
  /** A person picked the candidate: the model parses the CV even while they are held (AIV-P2-251). */
  picked: boolean;
  /** Which read is kept on the row (AIV-P1-754), and the reader version that queued the CV's links (AIV-P1-703). */
  readKey: string | null;
  linksVersion: string | null;
  linksNotRead: number;
};

/** Over one workspace-scoped transaction; every method filters by `workspaceId`. */
export type CvParseStore = {
  /**
   * Inserts the `cv` source and its pending parse, unless the candidate already has a `cv` source for the file (a
   * concurrent one included): then neither is kept and that source's id is returned.
   */
  insertOrGet(source: EvidenceSource): Promise<string | null>;
  find(workspaceId: string, sourceId: string): Promise<{ parse: CvParse; source: EvidenceSource } | null>;
  /** The parses of a CV file still to run (pending, or failed and waiting for a redelivery; not `waiting`, which its schedule runs), by source id. */
  pendingForFile(workspaceId: string, fileId: string): Promise<string[]>;
  /**
   * Sets the status only while pending, waiting or failed; false when another delivery finished it first, and for `read`
   * when a person picked the candidate meanwhile.
   */
  finish(workspaceId: string, sourceId: string, status: Exclude<CvParseStatus, 'pending'>): Promise<boolean>;
  /**
   * A person picked the candidate (AIV-P2-251): their CVs kept as `read`, `waiting` for the budget or for a name, are pending again as
   * asked for `at`. Returns those, each once.
   */
  pick(workspaceId: string, candidateId: string, at: Date): Promise<string[]>;
  /** The statuses of the candidate's CVs the model has still to parse: `read`, and once picked `pending` or `waiting`. */
  awaited(workspaceId: string, candidateId: string): Promise<ReadonlySet<CvParseStatus>>;
  /**
   * Sets a parse that ended, or one still `pending` from before `staleBefore`, back to pending as asked for `at`, a
   * `parsed` one for its links only; false while it is being read, for a `refused` one, and in another workspace.
   */
  reread(workspaceId: string, sourceId: string, at: Date, staleBefore: Date): Promise<boolean>;
  /**
   * What the CV's links came to: how many work links were past the cap and not read (AIV-P1-470), how many links of any
   * kind were new, and the reader version that found them (AIV-P1-703); the last two null when the links behind the
   * file's words could not be read.
   */
  setLinks(
    workspaceId: string,
    sourceId: string,
    links: { linksNotRead: number; linksQueued: number | null; linksVersion: string | null },
  ): Promise<void>;
  /** The words of every item stored for the source. */
  excerpts(workspaceId: string, sourceId: string): Promise<string[]>;
  /** A pending parse waiting out a model outage counts as asked for at `at`, its next try (AIV-P1-424). */
  waitingForModel(workspaceId: string, sourceId: string, at: Date): Promise<void>;
  /**
   * Sets a `failed` parse, or one still `pending` from before `staleBefore`, back to pending as asked for `at`; null when
   * it is neither (or not this workspace's).
   */
  retry(workspaceId: string, sourceId: string, at: Date, staleBefore: Date): Promise<{ candidateId: string } | null>;
  /** Each candidate's newest CV source, with its file id, parse status and when the parse was last asked for. */
  newestPerCandidate(
    workspaceId: string,
    candidateIds: readonly string[],
  ): Promise<
    {
      candidateId: string;
      sourceId: string;
      fileId: string | null;
      status: CvParseStatus;
      requestedAt: Date;
      linksNotRead: number;
      linksQueued: number | null;
    }[]
  >;
  /** Every CV source of the candidate, newest first, with its file id and parse status (AIV-P1-707). */
  listForCandidate(
    workspaceId: string,
    candidateId: string,
  ): Promise<(Omit<CandidateCv, 'stuck' | 'askedAt'> & { requestedAt: Date })[]>;
  /** How many of the candidates' repository, document and link reads are still pending (AIV-P1-246). */
  /** `exceptSourceIds`: reads left out of the count. */
  pendingReads(workspaceId: string, candidateIds: string[], exceptSourceIds?: readonly string[]): Promise<number>;
  /** The text of every CV of the candidates that a finished read kept. */
  keptTexts(workspaceId: string, candidateIds: string[]): Promise<{ candidateId: string; text: string }[]>;
  /** A finished read of the same file in this workspace, by `readKey`, or null. */
  keptRead(workspaceId: string, readKey: string): Promise<KeptRead | null>;
  /** Keeps the read on the parse's own row, so it is erased with the candidate. */
  keepRead(workspaceId: string, sourceId: string, readKey: string, read: KeptRead): Promise<void>;
  /** Whether the source already has claims: a full parse then adds no second set (AIV-P1-703). */
  hasItems(workspaceId: string, sourceId: string): Promise<boolean>;
  insertItems(items: EvidenceItem[], notes: SourceNote[]): Promise<void>;
  notes(workspaceId: string, sourceId: string): Promise<SourceNote[]>;
};

export type CvPorts = Pick<Ports, 'authorize' | 'newId' | 'now'> & {
  cvStoreFor(tx: Tx): CvParseStore;
  /** Writes `CvParseRequested.v1` to the outbox in `tx`; `dedupeKey` defaults to the source id, a retry passes its own. */
  publishParseRequested(
    tx: Tx,
    source: Pick<EvidenceSource, 'id' | 'workspaceId' | 'candidateId' | 'createdAt'>,
    dedupeKey?: string,
  ): Promise<void>;
};

/**
 * A candidate's CV for a job, as the ranking and the profile show it (AIV-P1-165): the newest CV's parse status, and
 * why mapping the candidate's evidence to the job failed for good (null when it did not). `cv` is null when no CV was
 * added.
 */
export type CvStatusView = {
  candidateId: string;
  /** `linksNotRead`: the CV's work links past the cap of 5, not read (AIV-P1-470). */
  cv:
    | ({ sourceId: string; fileId: string | null; status: CvParseStatus; linksNotRead?: number } & Partial<CvReadState>)
    | null;
  mappingFailed: MappingFailureReason | null;
  /** Mapped, and nothing links to the job's competencies (AIV-P1-468): read, but found nothing that speaks to them. */
  nothingFound: boolean;
  /** With `nothingFound`: how many lines were read and could not be used (AIV-P1-782); absent when none. */
  uncited?: number;
};

/** How a CV's latest read stands, beside its status. */
export type CvReadState = {
  /** A `failed` status that is only a read with no result for too long (AIV-P1-705): not read yet, not unreadable. */
  stuck?: true;
  /** When the read was last asked for: a person's re-read is over once this is theirs and it is no longer pending. */
  askedAt: Date;
  /** How many new links the last finished read queued; null until one ends, and for a re-read that failed (AIV-P1-703). */
  linksQueued: number | null;
};

/** One stored CV of a candidate (AIV-P1-707): opaque ids, its read status and when it came in. */
export type CandidateCv = {
  sourceId: string;
  fileId: string | null;
  status: CvParseStatus;
  addedAt: Date;
} & CvReadState;

/** Which CV "Re-read CV and links" is for (AIV-P1-703): `sourceId`, or the candidate's newest without one. */
export type RereadTarget = { candidateId: string; jobId: string; sourceId?: string | undefined };
/** The links a re-read would queue: those the CV lists that are not read, pending or kept already. */
export type RereadLinks = { repositories: number; profiles: number; links: number };
export type RereadPlan = RereadLinks | 'nothing_new' | null;

export type RequestCvParseInput = {
  candidateId: string;
  /** The files module's id of the uploaded CV (purpose `cv`); parsed once it is clean. */
  fileId: string;
  synthetic: boolean;
};

export type CvParseView = {
  status: CvParseStatus;
  /** "Unusual content in this source" notes, CV order; they change no score, strength, provenance or stage. */
  notes: Pick<SourceNote, 'reason' | 'excerpt' | 'excerptSpan'>[];
};

/**
 * Stores a pending `cv` source for the file and queues its parse (`CvParseRequested.v1`), once per candidate and file:
 * a second request returns the first source's id and queues nothing. No authorisation here: `requestCvParse` authorises
 * a person; the `ApplicationReceived.v1` handler runs as the system in its envelope's workspace and passes only the
 * arrival's own CV files for the arrival's own person (AIV-P1-079).
 */
export async function queueCvParse(
  ports: Pick<CvPorts, 'cvStoreFor' | 'publishParseRequested' | 'newId' | 'now'>,
  tx: Tx,
  workspaceId: string,
  input: RequestCvParseInput,
): Promise<{ sourceId: string; queued: boolean }> {
  const at = ports.now();
  const source: EvidenceSource = {
    id: ports.newId(),
    workspaceId,
    candidateId: input.candidateId,
    kind: 'cv',
    label: CV_LABEL,
    url: null,
    blobFileId: input.fileId,
    capturedAt: at,
    checkedAt: null,
    checkMethod: null,
    synthetic: input.synthetic,
    createdAt: at,
    textFingerprint: null,
  };
  const existing = await ports.cvStoreFor(tx).insertOrGet(source);
  if (existing) return { sourceId: existing, queued: false };
  await ports.publishParseRequested(tx, source);
  return { sourceId: source.id, queued: true };
}

/** Asks the model to parse the CVs kept while the person was held (AIV-P2-251), once each; a second call finds none. */
export async function parsePicked(
  ports: Pick<CvPorts, 'cvStoreFor' | 'publishParseRequested' | 'newId' | 'now'>,
  tx: Tx,
  workspaceId: string,
  candidateId: string,
): Promise<void> {
  const createdAt = ports.now();
  for (const id of await ports.cvStoreFor(tx).pick(workspaceId, candidateId, createdAt))
    await ports.publishParseRequested(
      tx,
      { id, workspaceId, candidateId, createdAt },
      `cv-parse:${id}:picked:${ports.newId()}`,
    );
}

// A `budget` failure (AIV-P2-160) can be tried again; a `refused` one cannot.
const RETRYABLE = ['failed', 'budget'] as const;

// Lower case, as PostgreSQL gives an id back: a caller's may be in either.
const forJob = (r: { jobId: string; candidateId: string }) => `${r.jobId} ${r.candidateId}`.toLowerCase();

export function cvParseUseCases(
  ports: CvPorts &
    Pick<Ports, 'audit' | 'candidateJob' | 'peopleInReach' | 'publishMappingRequested' | 'storeFor'> &
    Pick<ParsePorts, 'readLocally' | 'readLinks'> & {
      mappingStoreFor(tx: Tx): MappingStore;
      /** The addresses of every link of the candidate that is read, pending or kept: URLs, and profiles' logins. */
      knownLinks(tx: Tx, workspaceId: string, candidateId: string): Promise<ReadonlySet<string>>;
      /** A clean file, read in a transaction of its own; absent where the app has no storage. */
      readFile?: ((workspaceId: string, fileId: string) => ReturnType<ParsePorts['readCleanFile']>) | undefined;
      /** How long a read may wait for a result before it is stuck. */
      stuckMs?: number | undefined;
    },
) {
  const { stuckMs = PARSE_GIVE_UP_MS } = ports;
  const { cvStoreFor, authorize, audit, candidateJob, mappingStoreFor, publishMappingRequested, newId, now } = ports;
  const access = candidateAccess(ports);
  /**
   * Every role with a grant on the job; a job-scoped member, and a recruiter in a group (ADR-029 point 11), is checked
   * on each candidate's own job.
   */
  const authorizeCandidates = async (ctx: WorkspaceContext, jobId: string, candidateIds: string[]) => {
    if (!JOB_SCOPED_ROLES.includes(ctx.role) && !ctx.reach) return authorize(ctx, 'candidate.view');
    for (const id of candidateIds)
      await authorize(ctx, 'candidate.view', (await candidateJob(ctx, id, jobId)) ?? undefined);
  };
  /** A parse whose last delivery never reached the handler stays pending for good: past the limit it reads as failed. */
  const readState = <C extends { status: CvParseStatus; requestedAt: Date }>({ requestedAt: askedAt, ...cv }: C) =>
    cv.status === 'pending' && askedAt.getTime() < now().getTime() - stuckMs
      ? { ...cv, askedAt, status: 'failed' as const, stuck: true as const }
      : { ...cv, askedAt };
  /** The CV a re-read is for, once its job is authorised, open and the candidate's. */
  const cvToReread = async (ctx: WorkspaceContext, { candidateId, jobId, sourceId }: RereadTarget) => {
    const job = await candidateJob(ctx, candidateId, jobId);
    // SAFETY: a recruiter in a group is refused a candidate she does not see and an unknown one alike (ADR-029 point 11).
    if (job || ctx.reach) await authorize(ctx, 'candidate.create', job ?? undefined);
    if (!job) throw new EvidenceError('not_found');
    assertJobOpen(job);
    const store = cvStoreFor(ctx.tx);
    const id = sourceId ?? (await store.newestPerCandidate(ctx.workspaceId, [candidateId]))[0]?.sourceId;
    const found = id ? await store.find(ctx.workspaceId, id) : null;
    // SAFETY: a CV named by id must be this candidate's, whose job was authorised above (AGENTS.md 1.3).
    if (found?.parse.candidateId !== candidateId.toLowerCase()) throw new EvidenceError('cv_not_found');
    return {
      ...found,
      linksRead: ['read', 'parsed'].includes(found.parse.status) && found.parse.linksVersion === READ_VERSION,
    };
  };
  /** Each job's candidates' CV statuses for it, in the order given. The caller has authorised them. */
  async function statusesOf(ctx: WorkspaceContext, candidatesOf: ReadonlyMap<string, readonly string[]>) {
    const jobIds = [...candidatesOf.keys()];
    const candidateIds = [...new Set([...candidatesOf.values()].flat())];
    const mappings = mappingStoreFor(ctx.tx);
    const failed = new Map(
      (await mappings.failed(ctx.workspaceId, jobIds, candidateIds)).map((f) => [forJob(f), f.reason]),
    );
    const newest = await cvStoreFor(ctx.tx).newestPerCandidate(ctx.workspaceId, candidateIds);
    const cvs = new Map(newest.map(({ candidateId, ...cv }) => [candidateId, readState(cv)]));
    const empty = new Map(
      (await mappings.withoutLinks(ctx.workspaceId, jobIds, candidateIds)).map((r) => [forJob(r), r]),
    );
    const asked = new Map(newest.map((c) => [c.candidateId, c.requestedAt]));
    return new Map(
      [...candidatesOf].map(([jobId, ids]) => [
        jobId,
        ids.map((candidateId): CvStatusView => {
          const run = empty.get(forJob({ jobId, candidateId }));
          const parsedAsked = asked.get(candidateId.toLowerCase());
          // Only a run made for the current CV: an empty run older than a new upload's parse says nothing of it.
          const nothingFound = !!run && (!parsedAsked || run.createdAt.getTime() >= parsedAsked.getTime());
          return {
            candidateId,
            cv: cvs.get(candidateId.toLowerCase()) ?? null,
            mappingFailed: failed.get(forJob({ jobId, candidateId })) ?? null,
            nothingFound,
            ...(nothingFound && run.uncited > 0 && { uncited: run.uncited }),
          };
        }),
      ]),
    );
  }
  // shortcut: the closed checks below read the job without a lock, so a run asked for in the moment of a close may still be
  // queued; use the jobs module's `holdOpen`, as a send does, if a closed job's score is ever seen to change that way.
  /**
   * A person asks for a candidate's evidence to be assessed for the job while the job runs ("Re-assess", or the Inbox's
   * first pass): queues `EvidenceMappingRequested.v1` for that candidate and job only, ending a recorded failure too.
   * The new mapping re-scores through `EvidenceMapped.v1` and makes the first pass; a changed score is audited there.
   * Audited as the last statement, with `reason`.
   */
  // shortcut: no approved-rubric check here; the mapping stores nothing without one, and the ranking and the Inbox offer
  // this only on rows of a job with an approved version. Read the rubric here if another caller offers it before approval.
  const queueAssessments = async (
    ctx: WorkspaceContext,
    targets: readonly { candidateId: string; jobId: string }[],
    reason: 're-assess' | 'first-pass',
  ): Promise<void> => {
    // Every person is checked before anything is written, so one refusal queues nothing for anyone.
    for (const { candidateId, jobId } of targets) {
      const job = await candidateJob(ctx, candidateId, jobId);
      // SAFETY: a job the candidate never applied to is refused: the mapping checks no application, so it would score
      // them for it (AGENTS.md 1.3).
      if (!job) throw new EvidenceError('not_found');
      await authorize(ctx, 'candidate.create', job);
      // SAFETY: no person can ask for a run on a closed job until it is reopened (AIV-P1-725).
      assertJobOpen(job);
    }
    const queued: { candidateId: string; jobId: string; failed: boolean }[] = [];
    const store = mappingStoreFor(ctx.tx);
    for (const { candidateId, jobId } of targets) {
      // The Inbox's first pass leaves a mapping the content filter refused (AIV-P1-167): the same text would be refused
      // again, so a person reads that CV ("CV needs a look"); nothing is queued or audited for them.
      if (
        reason === 'first-pass' &&
        (await store.failed(ctx.workspaceId, [jobId], [candidateId]))[0]?.reason === 'refused'
      )
        continue;
      // For the first pass, ending only a `failed` failure is a second guard behind the skip above: a refused one stays.
      // shortcut: a re-assess ends a `refused` failure too (AIV-P1-167): a candidate scored before a later mapping was
      // refused keeps "Re-assess", whose run the filter may refuse again (one request, recorded `refused` again). Pass
      // 'failed' for it too if the pilot shows recruiters re-assessing refused candidates in vain.
      const failed = await store.clearFailure(
        ctx.workspaceId,
        candidateId,
        jobId,
        reason === 'first-pass' ? RETRYABLE : undefined,
      );
      await parsePicked(ports, ctx.tx, ctx.workspaceId, candidateId);
      await publishMappingRequested(ctx.tx, { workspaceId: ctx.workspaceId, candidateId, jobId }, now());
      queued.push({ candidateId, jobId, failed });
    }
    for (const { candidateId, jobId, failed } of queued)
      await audit(ctx, {
        action: 'evidence.retried',
        subject: { type: 'candidate', id: candidateId },
        before: { mappingFailed: failed },
        // The reason tells a re-assess apart from a "Try again" (AIV-P1-260): one that changes nothing stores no new run.
        after: { status: 'pending', jobId, reason },
      });
  };
  return {
    /** Stores a pending `cv` source for the file and asks the worker to parse it (`evidence.cv.parse`). */
    // shortcut: a member's call is not checked to pass the candidate's own file (files carry no owner link); the
    // arrival handler scopes its files itself (AIV-P1-079), and a screen that calls this must pass only the candidate's
    // own CV file ids.
    async requestCvParse(ctx: WorkspaceContext, input: RequestCvParseInput): Promise<{ sourceId: string }> {
      await access.onCandidate(ctx, 'candidate.create', input.candidateId);
      const { sourceId } = await queueCvParse(ports, ctx.tx, ctx.workspaceId, input);
      return { sourceId };
    },

    /**
     * A person asks for a CV that could not be read to be read again (AIV-P1-134): only a `failed` parse, or one pending
     * past `stuckMs` (shown as not read yet), set back to pending, with `CvParseRequested.v1` for the same source; never
     * a new source. `jobId` is the job it is asked from: one the candidate applied to, and not closed (AIV-P1-725).
     * Audited as the last statement.
     */
    async retryCvParse(ctx: WorkspaceContext, sourceId: string, jobId: string): Promise<void> {
      await access.open(ctx, 'candidate.create');
      const store = cvStoreFor(ctx.tx);
      const found = await store.find(ctx.workspaceId, sourceId);
      if (ctx.reach) {
        // SAFETY: a recruiter in a group retries only for a candidate on the job, which they work on (ADR-029 point
        // 11); a CV of anyone else, or no such CV, is refused alike.
        const mine = found && (await candidateJob(ctx, found.parse.candidateId, jobId));
        await authorize(ctx, 'candidate.create', mine ?? undefined);
      }
      if (!found) throw new EvidenceError('cv_not_found');
      const job = await candidateJob(ctx, found.parse.candidateId, jobId);
      if (!job) throw new EvidenceError('not_found');
      assertJobOpen(job);
      const at = now();
      const retried = await store.retry(ctx.workspaceId, sourceId, at, new Date(at.getTime() - stuckMs));
      if (!retried) throw new EvidenceError('not_retryable');
      await ports.publishParseRequested(
        ctx.tx,
        { id: sourceId, workspaceId: ctx.workspaceId, candidateId: retried.candidateId, createdAt: at },
        `cv-parse:${sourceId}:retry:${newId()}`,
      );
      await audit(ctx, {
        action: 'evidence.retried',
        subject: { type: 'source', id: sourceId },
        before: { status: 'failed' },
        after: { status: 'pending', jobId },
      });
    },

    /**
     * What "Re-read CV and links" would queue (AIV-P1-703), for its preview; writes nothing. Access as `rereadCv`. The
     * answer reads the file, so it is a function the caller runs once its transaction has ended: null when it cannot be
     * counted here (a scan, or a file whose links could not be read), and `nothing_new` when today's reader has read
     * this CV's links already.
     */
    async planReread(ctx: WorkspaceContext, target: RereadTarget): Promise<() => Promise<RereadPlan>> {
      const { source, linksRead } = await cvToReread(ctx, target);
      const { workspaceId } = ctx;
      const known = await ports.knownLinks(ctx.tx, workspaceId, source.candidateId);
      const fresh = (addresses: string[]) => addresses.filter((address) => !known.has(address)).length;
      return async () => {
        if (linksRead) return 'nothing_new';
        const file = source.blobFileId && (await ports.readFile?.(workspaceId, source.blobFileId));
        if (!file || typeof file === 'string') return null;
        const layout = await ports.readLocally(file.data);
        if (!layout) return null;
        const behind = await ports.readLinks(file.data);
        if (!behind) return null;
        const found = linksInCv(layout, behind, detectUnusualContent);
        return {
          repositories: fresh(found.repositories),
          profiles: fresh(found.profiles),
          links: fresh(found.links),
        };
      };
    },

    /**
     * "Re-read CV and links" (AIV-P1-703): sets the CV back to pending and writes `CvParseRequested.v1` for the same
     * source. The worker reads the file again and queues its links through the guarded queues, once each; a parsed CV's
     * claims and score stay, and one not read yet gets its first full parse. Admins and recruiters, on the candidate's
     * job. Audited (`cv.reread`, with the planned counts) as the last statement. Null, with nothing written, when
     * today's reader has read this CV's links already. `EvidenceError('not_found')` for a job they never applied to,
     * `cv_not_found` for no such CV of theirs, `not_retryable` while it is being read or once the content filter
     * refused its text (it would be refused, and charged, again).
     */
    async rereadCv(
      ctx: WorkspaceContext,
      target: RereadTarget,
      planned: RereadLinks | null = null,
    ): Promise<{ askedAt: Date } | null> {
      const { parse, source, linksRead } = await cvToReread(ctx, target);
      if (linksRead) return null;
      const askedAt = now();
      const staleBefore = new Date(askedAt.getTime() - stuckMs);
      if (!(await cvStoreFor(ctx.tx).reread(ctx.workspaceId, source.id, askedAt, staleBefore)))
        throw new EvidenceError('not_retryable');
      await ports.publishParseRequested(
        ctx.tx,
        { ...source, createdAt: askedAt },
        `cv-parse:${source.id}:reread:${newId()}`,
      );
      await audit(ctx, {
        action: 'cv.reread',
        note: 'Re-read CV and links',
        subject: { type: 'source', id: source.id },
        before: { status: parse.status },
        after: { status: 'pending', jobId: target.jobId, ...planned },
      });
      return { askedAt };
    },

    /**
     * A person asks for a candidate's evidence to be assessed again for the job after mapping failed for good
     * (AIV-P1-165): ends the failure and queues `EvidenceMappingRequested.v1` for that candidate and job only. Audited
     * as the last statement. A `refused` failure is not retryable (AIV-P1-167): the content filter would refuse the same
     * text again, so it stays, and nothing is queued or audited.
     */
    async retryMapping(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<void> {
      const job = await candidateJob(ctx, candidateId, jobId);
      // SAFETY: with no job read, nothing says whether it is closed: an application a duplicate merge emptied, for one,
      // keeps its recorded failure (AIV-P1-725).
      if (!job) throw new EvidenceError('not_found');
      await authorize(ctx, 'candidate.create', job);
      assertJobOpen(job);
      if (!(await mappingStoreFor(ctx.tx).clearFailure(ctx.workspaceId, candidateId, jobId, RETRYABLE)))
        throw new EvidenceError('not_retryable');
      await parsePicked(ports, ctx.tx, ctx.workspaceId, candidateId);
      await publishMappingRequested(ctx.tx, { workspaceId: ctx.workspaceId, candidateId, jobId }, now());
      await audit(ctx, {
        action: 'evidence.retried',
        subject: { type: 'candidate', id: candidateId },
        before: { status: 'mapping_failed' },
        after: { status: 'pending', jobId },
      });
    },

    reassess: (ctx: WorkspaceContext, candidateId: string, jobId: string) =>
      queueAssessments(ctx, [{ candidateId, jobId }], 're-assess'),

    /** "Run first pass on N" (AIV-P1-333): every person checked, then queued, then audited, in the caller's transaction. */
    runFirstPass: (ctx: WorkspaceContext, targets: readonly { candidateId: string; jobId: string }[]) =>
      queueAssessments(ctx, targets, 'first-pass'),

    /** Each of the job's candidates' CV status (AIV-P1-165); a job-scoped member is checked on each candidate's job. */
    async listCvStatuses(ctx: WorkspaceContext, jobId: string, candidateIds: string[]): Promise<CvStatusView[]> {
      await authorizeCandidates(ctx, jobId, candidateIds);
      return (await statusesOf(ctx, new Map([[jobId, candidateIds]]))).get(jobId) ?? [];
    },

    async listCvStatusesForJobs(
      ctx: WorkspaceContext,
      candidatesOf: ReadonlyMap<string, readonly string[]>,
    ): Promise<Map<string, CvStatusView[]>> {
      // SAFETY: no job named on purpose: a job-scoped role is refused, so no job's scope needs checking (AGENTS.md 1.3).
      // A recruiter in a group reads only the candidates they see on each job (ADR-029 point 11).
      const seen = await access.narrowed(ctx, 'candidate.view');
      if (!seen) return statusesOf(ctx, candidatesOf);
      return statusesOf(
        ctx,
        new Map([...candidatesOf].map(([jobId, ids]) => [jobId, ids.filter((id) => seen(id, jobId))])),
      );
    },

    /** How many of the job's candidates' evidence reads are still pending (AIV-P1-246), with `listCvStatuses`' access. */
    async countPendingReads(ctx: WorkspaceContext, jobId: string, candidateIds: string[]): Promise<number> {
      await authorizeCandidates(ctx, jobId, candidateIds);
      // A recruiter in a group does not count the reads another job's evidence request started (ADR-029 point 11).
      // A read with no request (a CV's link, a repository, a document) carries no job: it is the person's, and counts
      // for each of their jobs, for everyone.
      const hidden = ctx.reach ? [...(await access.otherJobSources(ctx, candidateIds))] : [];
      return cvStoreFor(ctx.tx).pendingReads(ctx.workspaceId, candidateIds, hidden);
    },

    /**
     * Each stored CV of the candidate (AIV-P1-707), for the profile's CV card. `file.download`: admins and recruiters,
     * the members who may open the file; a pending parse past the give-up limit reads as failed, as on the ranking.
     */
    async listCandidateCvs(ctx: WorkspaceContext, candidateId: string): Promise<CandidateCv[]> {
      await access.onCandidate(ctx, 'file.download', candidateId);
      return (await cvStoreFor(ctx.tx).listForCandidate(ctx.workspaceId, candidateId)).map(readState);
    },

    async getCvParse(ctx: WorkspaceContext, sourceId: string): Promise<CvParseView | null> {
      await access.open(ctx, 'candidate.view');
      const store = cvStoreFor(ctx.tx);
      const found = await store.find(ctx.workspaceId, sourceId);
      if (!found || !(await access.sees(ctx, 'candidate.view', found.parse.candidateId))) return null;
      const notes = await store.notes(ctx.workspaceId, sourceId);
      return {
        status: found.parse.status,
        notes: notes.map(({ reason, excerpt, excerptSpan }) => ({ reason, excerpt, excerptSpan })),
      };
    },
  };
}

/** The applicant as the CV parse needs them: the identifiers the model never sees, and whether the name is a placeholder. */
export type CvApplicant = { displayName: string; unnamed: boolean; emails: string[]; phones: string[] };

export type ParsePorts = Pick<CvPorts, 'cvStoreFor' | 'newId' | 'now'> &
  Pick<HoldPorts, 'personHeld'> &
  Pick<Ports, 'publishRecorded'> & {
    /**
     * A clean file's purpose, type and bytes (the files module, in `tx`); `pending` while it waits for its scan,
     * `rejected` when it never will be clean.
     */
    readCleanFile(
      tx: Tx,
      workspaceId: string,
      fileId: string,
    ): Promise<{ purpose: string; contentType: string; data: Buffer } | 'pending' | 'rejected'>;
    /** `readCleanFile` in steps: the file's row in a `read` transaction, its bytes after that one closed (AIV-P1-422). */
    fetchCleanFile(
      read: Steps['read'],
      workspaceId: string,
      fileId: string,
    ): Promise<{ purpose: string; contentType: string; data: Buffer } | 'pending' | 'rejected'>;
    documentIntelligence: DocumentIntelligencePort;
    /** The free read (AIV-P1-753), or null when it is not sure of the file and Document Intelligence must read it. Never throws. */
    readLocally(data: Buffer): Promise<CvLayout | null>;
    /** The hex SHA-256 of a file's bytes. */
    sha256(data: Buffer): string;
    /** The links behind the file's words (AIV-P1-704); null when the file's link table could not be read. Never throws. */
    readLinks(data: Buffer): Promise<CvLink[] | null>;
    /**
     * `parseCvRequest` of @credalent/ai on the CV text as the one `cv` source, checked by the citation contract, with
     * the applicant's identifiers (AIV-P1-080). Called with no transaction open.
     */
    extract(
      workspaceId: string,
      candidateId: string,
      sourceId: string,
      text: string,
      /** The name read from the CV when the applicant is still unnamed: redacted along with the record's own. */
      names: string[],
      applicant: CvApplicant,
    ): Promise<CvExtraction>;
    /** The applicant's name and contact details, and whether the name is still the intake placeholder (candidates, in `tx`). */
    readPerson(tx: Tx, workspaceId: string, candidateId: string): Promise<CvApplicant | null>;
    /** Names an unnamed applicant from the CV and audits it, as the system, in `tx`; never overwrites a name. */
    nameApplicant(tx: Tx, workspaceId: string, candidateId: string, name: string): Promise<void>;
    /** `queueRepositoryRead` (AIV-P1-076): one pending read per candidate and link, as the system, in `tx`. This and the two below: false when it was asked for before. */
    queueRead(tx: Tx, workspaceId: string, input: RequestRepositoryReadInput): Promise<boolean>;
    /** `queueLinkRead` (AIV-P1-470): one pending read per candidate and link, by the guarded link reader, in `tx`. */
    queueLink(tx: Tx, workspaceId: string, input: RequestLinkReadInput & { via: LinkVia }): Promise<boolean>;
    /** `queueProfileExpansion` (AIV-P1-112): one pending expansion per candidate and profile, in `tx`. */
    queueProfile(tx: Tx, workspaceId: string, input: Parameters<typeof queueProfileExpansion>[3]): Promise<boolean>;
    /** Adds the CV's emails and phones to the candidate record (the candidates module, in `tx`). */
    recordContact(
      tx: Tx,
      workspaceId: string,
      candidateId: string,
      contact: { emails: string[]; phones: string[] },
    ): Promise<void>;
  };

/** The statuses a parse still runs from. */
const OPEN: readonly CvParseStatus[] = ['pending', 'waiting', 'failed'];

/** How one CV parse or document read ended, on its span (AIV-P1-125): a listed word, never the file or its text. */
export const parseOutcome = (outcome: ListedValue<'credalent.evidence.parse_outcome'>) =>
  annotateSpan({ 'credalent.evidence.parse_outcome': outcome });

/**
 * Answers a redelivery cannot change: the source shows "This CV could not be read." (or, for the content filter,
 * that a person should read it) and the message completes.
 */
// A CV over the source cap (AIV-P2-062) is one: never truncated, it is not read automatically.
const PERMANENT_AI_FAILURES = [SchemaMismatch, UncitedOutput, InvalidCitation, SourceTooLong, ContentFiltered];

/**
 * The worker job `evidence.cv.parse`: reads the clean CV, takes its text and layout from a finished read of the same file
 * (AIV-P1-754), the free reader (AIV-P1-753) or Document Intelligence, in that order,
 * asks the model for its statements under the citation contract, and stores every statement as a claim with the CV's
 * "Unusual content in this source" notes, all in `tx`. A held person's CV stops before the model (AIV-P2-251): its text,
 * notes, links and name are kept, and it ends `read` until a person picks them. A file still in quarantine leaves the parse pending (FileClean.v1
 * runs it again). A `failed` parse runs again on a redelivery, and a `waiting` one when its scheduled time comes. Throws what another delivery may fix (a timeout, throttling, an outage); on the last one the worker records "We could not read this CV. Try again.". Returns the
 * status and the number of notes, or null when there was nothing to do.
 */
// Read first, call outside, write last (AIV-P1-422): the Blob read, Document Intelligence and the model run with no
// transaction open; the parse's rows are read in a short transaction and stored in one.
export async function parseCv(
  ports: ParsePorts,
  steps: Steps,
  workspaceId: string,
  sourceId: string,
): Promise<{ status: CvParseStatus; notes: number; candidateId: string } | null> {
  const {
    cvStoreFor,
    publishRecorded,
    fetchCleanFile,
    documentIntelligence,
    readLocally,
    sha256,
    readLinks,
    extract,
    readPerson,
    nameApplicant,
    recordContact,
    queueRead,
    queueLink,
    queueProfile,
    personHeld,
    newId,
    now,
  } = ports;
  const found = await steps.read((tx) => cvStoreFor(tx).find(workspaceId, sourceId));
  if (!found || !OPEN.includes(found.parse.status) || !found.source.blobFileId) return null;
  const { source } = found;
  const file = await fetchCleanFile(steps.read, workspaceId, found.source.blobFileId);
  if (file === 'pending') return null;
  // `waiting` (the budget) is no outcome yet: the parse runs again tomorrow.
  const end = async (
    requested: Exclude<CvParseStatus, 'pending'>,
    outcome: Parameters<typeof parseOutcome>[0] | null = 'unreadable',
  ) => {
    if (outcome) parseOutcome(outcome);
    // A re-read that cannot read the file leaves the CV as it was: its claims and score stand (AIV-P1-703).
    const status = found.parse.reread ? 'parsed' : requested;
    // A `waiting` parse is stored in a plain step, so the handler's reschedule comes before the message is claimed.
    const store = status === 'waiting' ? steps.read : steps.write;
    return (await store((tx) => cvStoreFor(tx).finish(workspaceId, sourceId, status)))
      ? { status, notes: 0, candidateId: source.candidateId }
      : null;
  };
  // A file rejected before the parse was asked for never sends another event, so the parse ends here.
  if (file === 'rejected') return end('unreadable');

  if (file.purpose !== 'cv' || !looksLike(file.contentType, file.data)) return end('unreadable');
  const readKey = `${READ_VERSION}:${sha256(file.data)}`;
  // A person's re-read (AIV-P1-703) reads the file itself.
  const kept = found.parse.reread ? null : await steps.read((tx) => cvStoreFor(tx).keptRead(workspaceId, readKey));
  const free = kept?.layout ?? (await readLocally(file.data));
  annotateSpan({ 'credalent.evidence.cv_reader': kept ? 'kept' : free ? 'local' : 'azure' });
  let layout: CvLayout;
  try {
    layout = free ?? (await documentIntelligence.analyze(file.data, file.contentType, true));
  } catch (error) {
    if (error instanceof DocumentUnreadable) return end('unreadable');
    throw error;
  }
  if (!layout.content.trim()) return end('unreadable');
  // Before the paid extraction; never throws, and the text's own links are queued when the link table cannot be read.
  const behind = await readLinks(file.data);

  const instructions = detectUnusualContent(layout.content);
  // Every link the CV lists, by the same guarded queues as a first parse; each queue reads a link once per candidate, so
  // a re-read (AIV-P1-703) queues only what is new, and a held person's links are kept, not fetched (AIV-P2-160).
  const queueLinks = async (tx: Tx, linksVersion: string | null) => {
    const listed = linksInCv(layout, behind ?? [], detectUnusualContent);
    const { candidateId, synthetic } = source;
    const queued: boolean[] = [];
    // A repository the CV links is read like an application's link. No login and no emails: CV contact is unverified, so
    // it never makes commits count as the candidate's (the read then says authorship is unclear).
    for (const url of listed.repositories)
      queued.push(await queueRead(tx, workspaceId, { candidateId, url, githubLogin: null, emails: [], synthetic }));
    // Any other work link (a portfolio, a case study, GitLab) goes to the guarded link reader (AIV-P1-470).
    for (const url of listed.links)
      queued.push(await queueLink(tx, workspaceId, { candidateId, url, label: LINK_LABEL, synthetic, via: 'cv' }));
    // A profile the CV links is expanded on the worker, never fetched here; its repositories stay "Authorship unclear".
    for (const login of listed.profiles)
      queued.push(await queueProfile(tx, workspaceId, { candidateId, login, synthetic }));
    await cvStoreFor(tx).setLinks(workspaceId, sourceId, {
      // Without the link table this count is of the text's links only, so it never lowers an earlier read's.
      linksNotRead: behind ? listed.notRead : Math.max(listed.notRead, found.parse.linksNotRead),
      // SAFETY: links that could not be read are never "read" or "none new", so a person can ask for them again.
      linksQueued: queued.filter(Boolean).length || (behind ? 0 : null),
      // shortcut: a file whose link table can never be read offers a re-read for ever, each confirm one audit entry and at
      // most one Document Intelligence read; store a permanent failure apart from a timeout if the pilot shows repeated
      // re-reads.
      linksVersion: behind && linksVersion,
    });
  };
  // A parsed CV a person asked to read again is read for its links only (AIV-P1-703): no second model call, no second set
  // of claims, no new mapping, so the score cannot move.
  const { reread, readKey: keptKey } = found.parse;
  const rereadLinks = (linksVersion: string | null) =>
    steps.write(async (tx) => {
      if (!(await cvStoreFor(tx).finish(workspaceId, sourceId, 'parsed'))) return null;
      parseOutcome('ok');
      await queueLinks(tx, linksVersion);
      return { status: 'parsed' as const, notes: 0, candidateId: source.candidateId };
    });
  const held = await steps.read((tx) => personHeld(tx, workspaceId, source.candidateId));
  // Someone held has no score to move, so their claims are refreshed too, unless this reader made them: then the model
  // would be paid for the same answer.
  const refresh = reread && !keptKey?.startsWith(`${READ_VERSION}:`) && held;
  if (reread && !refresh) return rereadLinks(READ_VERSION);
  const applicant = await steps.read((tx) => readPerson(tx, workspaceId, source.candidateId));
  if (!applicant) throw new Error('applicant not found for the CV parse');
  // The placeholder redacts nothing, so an unnamed applicant's CV goes to the model only once its name is known (AIV-P1-090).
  // The CV's name is redacted whether or not the record already has one (a typed "Sara O." must not leak "Okoye").
  const name = nameFromCv(layout.content);
  const hidden = hiddenText(layout, true);
  const base = { workspaceId, candidateId: source.candidateId, createdAt: now() };
  const notes = mergeNotes(instructions, hidden).map((n): SourceNote => ({
    ...base,
    id: newId(),
    sourceId,
    reason: n.reason,
    excerpt: n.excerpt,
    excerptSpan: pageSpan(layout, n.start),
  }));
  // SAFETY: mutation check: dropped this branch -> held-applications.test.ts "Arrival reads the CV only" failed (one model call each)
  let { picked } = found.parse;
  if (held && !reread && !picked) {
    // A plain step: picked while the CV was being read, the parse goes on to the model below, in this delivery.
    const stored = await steps.read(async (tx) => {
      const store = cvStoreFor(tx);
      // Another copy of the message finished it: nothing more to do, and nothing to pay for.
      if (!(await store.finish(workspaceId, sourceId, 'read'))) {
        const latest = (await store.find(workspaceId, sourceId))?.parse;
        return latest?.picked && OPEN.includes(latest.status) ? false : null;
      }
      await store.keepRead(workspaceId, sourceId, readKey, { layout });
      await queueLinks(tx, READ_VERSION);
      // A CV read again keeps the notes its first read stored.
      if ((await store.notes(workspaceId, sourceId)).length === 0) await store.insertItems([], notes);
      // SAFETY: no contact from the CV here: an address in it may be a relative's, a referee's or an agency's, and the first
      // on record is where every email to the candidate goes (AGENTS.md 1.2). The model reads it at the pick.
      // The audit write is the last statement before commit (AGENTS.md 3.6).
      if (name && applicant.unnamed) await nameApplicant(tx, workspaceId, source.candidateId, name);
      return true;
    });
    if (stored === null) return null;
    picked = !stored;
    if (stored) {
      parseOutcome('ok');
      return { status: 'read', notes: notes.length, candidateId: source.candidateId };
    }
  }
  if (applicant.unnamed && !name) {
    log.info({ 'evidence.source_id': sourceId, reason: 'name_not_found' }, 'cv parse ended: no name in the CV');
    // SAFETY: the CV was read, so someone picked is told a name is needed, never that it could not be read.
    return end(picked ? 'needs_name' : 'unreadable');
  }
  let extraction: CvExtraction;
  try {
    extraction =
      kept?.extraction ??
      (await extract(
        workspaceId,
        source.candidateId,
        sourceId,
        layout.content,
        namesFromCv(layout.content),
        applicant,
      ));
  } catch (error) {
    const permanent = PERMANENT_AI_FAILURES.some((kind) => error instanceof kind);
    // The links are read even when the model does not answer; no version, so a person can ask for the claims again.
    if (reread && (permanent || error instanceof BudgetExceeded)) return rereadLinks(null);
    // The daily budget is spent: the handler schedules the parse for the next UTC day (AIV-P1-089).
    if (error instanceof BudgetExceeded) return end('waiting', null);
    if (permanent)
      return end(
        error instanceof ContentFiltered ? 'refused' : 'unreadable',
        error instanceof SourceTooLong ? 'too_long' : 'failed',
      );
    throw error;
  }
  const { claims, contact, dropped } = cvClaims(extraction, layout, instructions);
  // Counted as the citation check counts its own: a number only, never the words.
  if (dropped) {
    const count = { 'credalent.ai.task': 'evidence.parseCv', 'credalent.ai.citation_failures': dropped };
    annotateSpan(count);
    log.warn(count, 'cv claims left out');
  }
  const items = claims.map((claim): EvidenceItem => ({
    ...claim,
    ...base,
    id: newId(),
    sourceId,
    synthetic: source.synthetic,
  }));
  return steps.write(async (tx) => {
    if (!(await cvStoreFor(tx).finish(workspaceId, sourceId, 'parsed'))) return null;
    parseOutcome('ok');
    await cvStoreFor(tx).keepRead(workspaceId, sourceId, readKey, { layout, extraction });
    // Read while the person was held (AIV-P2-251): the links were kept then, and their release queues them. Only a link
    // table that could not be read then and can be now has more to give.
    if (keptKey !== readKey || (behind && found.parse.linksVersion !== READ_VERSION))
      await queueLinks(tx, READ_VERSION);
    if (refresh) {
      // SAFETY: someone picked for assessment while the model ran keeps the claims their score rests on.
      const added = (await personHeld(tx, workspaceId, source.candidateId))
        ? newClaims(items, await cvStoreFor(tx).excerpts(workspaceId, sourceId))
        : [];
      if (added.length > 0) {
        await cvStoreFor(tx).insertItems(added, []);
        const ids = added.map((i) => i.id);
        // Keyed by the first new item: the source's own key was used by its first parse.
        await publishRecorded(tx, source, ids, `source:${sourceId}:${ids[0]}`);
      }
      return { status: 'parsed' as const, notes: 0, candidateId: source.candidateId };
    }
    // SAFETY: a source with claims never gets a second set, whatever asked for this parse (AIV-P1-703).
    if (await cvStoreFor(tx).hasItems(workspaceId, sourceId))
      return { status: 'parsed' as const, notes: 0, candidateId: source.candidateId };
    const noted = (await cvStoreFor(tx).notes(workspaceId, sourceId)).length > 0;
    await cvStoreFor(tx).insertItems(items, noted ? [] : notes);
    await recordContact(tx, workspaceId, source.candidateId, contact);
    // A parsed CV is always mapped (AIV-P1-468): the mapping reads its text, so one that yields no claim statement is
    // still read against each job's competencies, and is never left "Not yet scored" with no result at all.
    await publishRecorded(
      tx,
      source,
      items.map((i) => i.id),
    );
    // The audit write is the last statement before commit (AGENTS.md 3.6).
    if (name && applicant.unnamed) await nameApplicant(tx, workspaceId, source.candidateId, name);
    return { status: 'parsed' as const, notes: notes.length, candidateId: source.candidateId };
  });
}
