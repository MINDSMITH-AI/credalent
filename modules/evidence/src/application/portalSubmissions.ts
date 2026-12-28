import { ASKS_FOR, ASKS_FOR_PRIORITY, type AsksFor } from '../domain/credentials.ts';
import type { Tx } from '@credalent/db';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { NOTE_LIMIT, notesOf, submissionsOf } from '../domain/request.ts';
import { queueDocumentRead, type DocumentPorts } from './documentRead.ts';
import type { Ports } from './evidence.ts';
import { queueLinkRead, type LinkPorts } from './linkRead.ts';
import type { AnswerStore } from './portal.ts';
import type { RequestPorts, RequestStore } from './requests.ts';

/** How a citation names what the candidate sent: never their words or the file's name, which could name them. */
export const PORTAL_SOURCE_LABEL = 'Sent for the evidence request';

/** A request whose answers have been turned into evidence and read, for My desk (AIV-P1-042). */
export type AnsweredRequest = { requestId: string; candidateId: string; jobId: string; ingestedAt: Date };

/**
 * The candidate's newest sent evidence request for a job and what she answered, per competency it asked about
 * (AIV-P1-276): "Answers to your request" on the profile. `answer` is null while unanswered. `fileId` and `link` are
 * null for a hiring owner or interviewer, who see the summary and status only (AGENTS.md 1.9). `sourceIds` are the
 * evidence sources made from the answer, so the profile can tell whether a card cites it.
 */
export type RequestAnswers = {
  requestId: string;
  sentAt: Date;
  /** She sent her answers (answered, or closed after they were turned into evidence); false while she has not. */
  answered: boolean;
  rows: {
    competencyId: string;
    /** A link item (AIV-P1-500): `competencyId` is its source id, which names no competency. */
    linkItem?: true;
    answer: 'file' | 'link' | 'note' | 'cannot_share' | null;
    fileId: string | null;
    link: string | null;
    answeredAt: Date | null;
    sourceIds: string[];
    /** What was asked for by name (AIV-P1-561), and what a person recorded of what came back. */
    asksFor?: AsksFor;
    credential?: {
      sourceId: string;
      issuer: string;
      name: string;
      awardedOn: string | null;
      confirmed: boolean;
    };
  }[];
};

/** Over one workspace-scoped transaction; every method filters by `workspaceId`. */
export type PortalSubmissionStore = {
  insert(
    rows: { workspaceId: string; requestId: string; sourceId: string; candidateId: string; competencyId: string }[],
  ): Promise<void>;
  /**
   * The sources made from the request's answers, and any of the candidate's own links (the CV's) read again because an
   * answer gave its address, whichever of her requests that answer was for (AIV-P1-500).
   */
  sourcesOf(workspaceId: string, requestId: string): Promise<string[]>;
  /**
   * Deletes the sources, their items and every row that cites them (reads, notes, flags, links, comparisons, and a
   * later request's line quoting one of their mapped items); returns how many such request lines went, and the jobs a
   * deleted item was linked to. A link the CV gave (AIV-P1-500) keeps its source, address and request item, and reads as
   * not read again: only what was read from it goes.
   */
  deleteSources(
    workspaceId: string,
    sourceIds: string[],
  ): Promise<{ otherRequestLines: number; jobIds: ReadonlySet<string> }>;
  /** Stamps the request as turned into evidence; false when it was already (a second delivery does nothing). */
  markIngested(workspaceId: string, requestId: string, at: Date): Promise<boolean>;
  /**
   * True when every claim the request asks about is synthetic, so its sources are marked synthetic too; null when no
   * request item rests on an evidence item (competency asks only, AIV-P1-455): the candidate's own flag decides then.
   */
  synthetic(workspaceId: string, requestId: string): Promise<boolean | null>;
  /**
   * For mapping the candidate for the job: each portal source's requested competencies, and the competencies the
   * candidate chose to walk through in the interview on an answered (or since closed) request that was turned into evidence.
   */
  scope(
    workspaceId: string,
    candidateId: string,
    jobId: string,
  ): Promise<{ requested: Map<string, Set<string>>; deferred: Set<string> }>;
  /**
   * Answered requests `requestedBy` sent, processed, with no read of theirs still to run and something she sent left to
   * look at: an answer to an item or a question (none after a deletion), or, for a request with no item, the
   * "Practical facts" it asked for, which intake holds (AIV-P2-229); newest first.
   */
  answered(workspaceId: string, requestedBy: string): Promise<AnsweredRequest[]>;
  /** The candidate's newest sent request for the job with its answers (any status but draft); null when none. */
  answersOf(workspaceId: string, candidateId: string, jobId: string): Promise<RequestAnswers | null>;
};

export type IngestPorts = Pick<Ports, 'storeFor' | 'publishMappingRequested' | 'newId' | 'now'> &
  Pick<DocumentPorts, 'documentStoreFor' | 'publishReadRequested'> &
  Pick<LinkPorts, 'linkStoreFor' | 'publishLinkReadRequested'> & {
    requestStoreFor(tx: Tx): Pick<RequestStore, 'get'>;
    answerStoreFor(tx: Tx): Pick<AnswerStore, 'list'>;
    submissionStoreFor(tx: Tx): PortalSubmissionStore;
    /** The candidates module's flag on the person, for a request of competency asks only; absent, they read as synthetic. */
    personSynthetic?: (tx: Tx, workspaceId: string, candidateId: string) => Promise<boolean | null>;
  };

/**
 * The worker job `evidence.request.answered` (AIV-P1-042), on `EvidenceRequestAnswered.v1`: each file the candidate
 * sent becomes a `portal_submission` source read by `evidence.document.read` once its malware scan is clean (an infected
 * one is never read), and each link one read by `evidence.link.read`; mapping then links each only to the competencies
 * its ask named. A note (AIV-P1-286) becomes a source with one claim item and no read, mapped at once with the
 * "I cannot share this" answers, which map as "To check in interview". Submitted work stays
 * Candidate-submitted: nothing here corroborates it (AIV-P1-029). Runs once per request; the request row is locked,
 * so it waits for a deletion in flight and then finds nothing to read.
 */
// shortcut: a link the CV already gave keeps its CV source's kind and limit even when an item asked for a portfolio or a
// certificate (AIV-P1-561), so it cannot be issuer-confirmed; give it an asked-for source of its own if pilots send them.
// shortcut: a link the candidate already gave elsewhere (in the CV, or for an earlier request) is read again only when it
// could not be read before and the candidate did not send it as an answer then; a CV link read again still maps as a CV
// link, to any competency. Scope it to each ask if pilot recruiters expect it under the requested competency only.
export async function ingestAnswered(
  ports: IngestPorts,
  tx: Tx,
  workspaceId: string,
  requestId: string,
): Promise<{ sources: number; deferred: number } | null> {
  const request = await ports.requestStoreFor(tx).get(workspaceId, requestId, true);
  // Only this event runs it, so the request was answered; a person may have closed it since, and it is read anyway.
  if (request?.status !== 'answered' && request?.status !== 'closed') return null;
  const store = ports.submissionStoreFor(tx);
  if (!(await store.markIngested(workspaceId, requestId, ports.now()))) return null;
  // SAFETY: a request asking only for the listed profile (AIV-P1-210) has nothing to read or map: its answer is never
  // evidence (it is not in `list` either), so it counts zero and nothing is re-assessed.
  if (request.items.length === 0) return { sources: 0, deferred: 0 };
  const { candidateId, jobId } = request;
  const answers = await ports.answerStoreFor(tx).list(workspaceId, requestId);
  const { sent, deferred } = submissionsOf(answers);
  // SAFETY: an asks-only request (AIV-P1-455) has no item to read the flag from: the person's own flag says whether her
  // answers are synthetic, so a real candidate's are never marked synthetic; with no person read, synthetic, as before.
  const synthetic =
    (await store.synthetic(workspaceId, requestId)) ??
    (await ports.personSynthetic?.(tx, workspaceId, candidateId)) ??
    true;
  const base = { candidateId, label: PORTAL_SOURCE_LABEL, synthetic };
  let sources = 0;
  for (const submission of sent) {
    // What the items asked to see (AIV-P1-561) decides the answer's kind, label and so its limit.
    const wanted = new Set(
      request.items.filter((i) => submission.competencyIds.includes(i.competencyId)).map((i) => i.asksFor),
    );
    // One file or link given for two asks takes the most restrictive kind: ASKS_FOR_PRIORITY.
    const asksFor = ASKS_FOR_PRIORITY.find((a) => wanted.has(a));
    const as = asksFor ? ASKS_FOR[asksFor] : { kind: 'portal_submission' as const, label: PORTAL_SOURCE_LABEL };
    const sourceId =
      submission.fileId !== null
        ? (
            await queueDocumentRead(ports, tx, workspaceId, {
              ...base,
              ...as,
              fileId: submission.fileId,
            })
          ).sourceId
        : // The same guarded reader and limits as a CV link (AIV-P1-500); `portal` lets the profile list one it refused.
          // The CV link's own address makes no new source: one that could not be read is read again on the source it has.
          await queueLinkRead(ports, tx, workspaceId, {
            ...base,
            ...as,
            url: submission.link,
            via: 'portal',
          }).then((r) => (r.queued ? r.sourceId : null));
    if (sourceId === null) continue;
    sources++;
    await store.insert(
      submission.competencyIds.map((competencyId) => ({ workspaceId, requestId, sourceId, candidateId, competencyId })),
    );
  }
  // A note is the candidate's word with nothing to inspect (AGENTS.md 1.6): stored as written, with no read, as one
  // claim item. SAFETY: the mapping keeps every link from it a claim whatever the model says, and never an origin that
  // corroborates (`claimOnly`, domain/mapping.ts guardLinks), so it counts zero in the backed score.
  const notes = notesOf(answers);
  for (const { note, competencyIds } of notes) {
    const createdAt = ports.now();
    const sourceId = ports.newId();
    const common = { workspaceId, candidateId, synthetic: base.synthetic, createdAt };
    await ports.storeFor(tx).insert(
      {
        ...common,
        id: sourceId,
        kind: 'portal_submission',
        label: PORTAL_SOURCE_LABEL,
        url: null,
        blobFileId: null,
        capturedAt: createdAt,
        checkedAt: null,
        checkMethod: null,
        textFingerprint: null,
      },
      [
        {
          ...common,
          id: ports.newId(),
          sourceId,
          excerpt: note,
          excerptSpan: null,
          provenance: 'claim',
          strength: 'claim',
          limit: NOTE_LIMIT,
        },
      ],
      [],
    );
    await store.insert(
      competencyIds.map((competencyId) => ({ workspaceId, requestId, sourceId, candidateId, competencyId })),
    );
  }
  // A read's EvidenceRecorded.v1 maps the candidate again; with nothing to read, the notes and interview choices are
  // mapped now.
  if (deferred.length || notes.length || !sources)
    await ports.publishMappingRequested(tx, { workspaceId, candidateId, jobId }, ports.now());
  return { sources: sources + notes.length, deferred: deferred.length };
}

export function portalSubmissionUseCases(
  p: Pick<Ports, 'authorize' | 'candidateJob'> &
    Pick<RequestPorts, 'jobsInReach'> & { submissionStoreFor(tx: Tx): PortalSubmissionStore },
) {
  return {
    /**
     * "Answers to your request" (AIV-P1-276): every role granted the candidate's job reads the summary and status;
     * only admins and recruiters get the file id and link, the way to the raw file (AGENTS.md 1.9).
     */
    async getRequestAnswers(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<RequestAnswers | null> {
      const job = (await p.candidateJob(ctx, candidateId, jobId)) ?? undefined;
      await p.authorize(ctx, 'candidate.view', job);
      const found = await p.submissionStoreFor(ctx.tx).answersOf(ctx.workspaceId, candidateId, jobId);
      if (!found) return null;
      // SAFETY: only a member the file route would serve gets the way to the raw file or link (AGENTS.md 1.9): one rule,
      // `file.download`, decides both.
      // A recruiter in a group opens files on the job they see her on (ADR-029 point 11); with no job they are refused.
      const opens = await p.authorize(ctx, 'file.download', ctx.reach ? job : undefined).then(
        () => true,
        (error: unknown) => {
          if (error instanceof ForbiddenError) return false;
          throw error;
        },
      );
      return opens ? found : { ...found, rows: found.rows.map((r) => ({ ...r, fileId: null, link: null })) };
    },
    /**
     * My desk's "answered your evidence request" items (AIV-P1-042): the member's own answered requests whose answers
     * have been read. Admins and recruiters, as every request is.
     */
    async listAnsweredRequests(ctx: WorkspaceContext): Promise<AnsweredRequest[]> {
      // A recruiter in a group reads those on the jobs they see (ADR-029 point 11), not a refusal: My desk asks this
      // for everyone, as `listUndeliveredRequests` is asked.
      const mine = await p.jobsInReach(ctx);
      if (!mine) await p.authorize(ctx, 'candidate.create');
      // A read, so also on a job they only look at.
      for (const job of mine ?? []) await p.authorize(ctx, 'evidence_request.view', job);
      const rows = await p.submissionStoreFor(ctx.tx).answered(ctx.workspaceId, ctx.userId);
      return mine ? rows.filter((r) => mine.some((j) => j.jobId === r.jobId)) : rows;
    },
  };
}
