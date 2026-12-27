import { askedItem, type ANSWER_KINDS } from '../domain/credentials.ts';
import { detectUnusualContent } from '@credalent/ai';
import type { Tx } from '@credalent/db';
import type { WorkspaceContext } from '@credalent/workspaces';
import type { SourceNote } from '../domain/cv.ts';
import { checkSource, EvidenceError, type EvidenceItem, type EvidenceSource } from '../domain/evidence.ts';
import { fingerprintText } from '../domain/fingerprint.ts';
import {
  extractPage,
  linkItem,
  MAX_LINK_LENGTH,
  type LinkFailure,
  type LinkReadStatus,
  type LinkVia,
} from '../domain/link.ts';
import type { CvParseStore, ParsePorts } from './cvParse.ts';
import { flagCrossApplicantCopies, type Ports } from './evidence.ts';
import { candidateAccess } from './reach.ts';

/** `url` is the link exactly as supplied, shown as text with "We could not open this link"; never logged. */
export type LinkRead = {
  workspaceId: string;
  sourceId: string;
  candidateId: string;
  url: string;
  status: LinkReadStatus;
  title: string | null;
  /** `cv`: a work link written in the candidate's CV (AIV-P1-470); null or absent otherwise. */
  via?: LinkVia | null;
  /** Why a `not_reachable` read could not be read (AIV-P1-470), kept while it waits to be read again; null otherwise. */
  failure?: LinkFailure | null;
};

/** Why a fetch made no page; for tests and the store's `not_reachable`, never shown or logged with the URL. */
export type FetchFailure = Exclude<LinkFailure, 'empty'>;
/** Fetches a candidate-supplied link behind the SSRF guard (infrastructure/linkFetch.ts); never throws. */
export type FetchPage = (url: string) => Promise<{ ok: true; html: string } | { ok: false; reason: FetchFailure }>;

/** Over one workspace-scoped transaction; every method filters by `workspaceId`. */
export type LinkReadStore = {
  /** Stores the source and its pending read; returns the existing read's source id for the same candidate and URL. */
  insertOrGet(source: EvidenceSource, read: LinkRead): Promise<string | null>;
  find(workspaceId: string, sourceId: string): Promise<{ read: LinkRead; source: EvidenceSource } | null>;
  /**
   * Sets the status (and the title, or why it could not be read) only while pending or failed; false when another
   * delivery finished it first.
   */
  finish(
    workspaceId: string,
    sourceId: string,
    status: Exclude<LinkReadStatus, 'pending'>,
    found?: { title?: string | null; failure?: LinkFailure | null },
  ): Promise<boolean>;
  /**
   * Sends a `not_reachable` read back to `pending`, its source captured `at` (AIV-P1-500); false in any other status, so
   * a link already read is never read again and answers sent at once queue one read; and false for a link first sent as
   * an answer, which stays scoped to the request it was sent for.
   */
  requeue(workspaceId: string, sourceId: string, at: Date): Promise<boolean>;
  setFingerprint(workspaceId: string, sourceId: string, textFingerprint: string | null): Promise<void>;
  /** Every link read of the candidate, oldest source first, with its status (AIV-P1-469). */
  listForCandidate(
    workspaceId: string,
    candidateId: string,
  ): Promise<
    { sourceId: string; url: string; status: LinkReadStatus; via: LinkVia | null; failure: LinkFailure | null }[]
  >;
};

export type RequestLinkReadInput = {
  candidateId: string;
  /** As the candidate supplied it; a URL the guard refuses is stored and read as not reachable, with no request. */
  url: string;
  /** How the citation names it: "Shipped product: merchant help assistant". */
  label: string;
  synthetic: boolean;
};

export type LinkReadView = {
  status: LinkReadStatus;
  url: string;
  /** The source label every note is cited by (a page has no page numbers). */
  label: string;
  title: string | null;
  notes: Pick<SourceNote, 'reason' | 'excerpt'>[];
};

export type LinkPorts = Pick<Ports, 'newId' | 'now'> & {
  linkStoreFor(tx: Tx): LinkReadStore;
  /** Writes `LinkReadRequested.v1` to the outbox in `tx`, once per source unless `dedupeKey` names another read. */
  publishLinkReadRequested(tx: Tx, source: EvidenceSource, dedupeKey?: string): Promise<void>;
};

/**
 * Stores a pending `shipped_product` source (or `portal_submission`, a link the candidate sent on the portal,
 * AIV-P1-042) for the link and queues its read, once per candidate and URL. A link the candidate sends on the portal
 * that the CV or an arrival gave and that could not be read ("the page is back up", AIV-P1-500) is queued again on the
 * source it has. `queued` is false when no read was queued. Throws
 * `EvidenceError('source_url')` for an empty link or one longer than MAX_LINK_LENGTH.
 */
export async function queueLinkRead(
  ports: LinkPorts,
  tx: Tx,
  workspaceId: string,
  input: RequestLinkReadInput & { kind?: 'shipped_product' | (typeof ANSWER_KINDS)[number]; via?: LinkVia },
): Promise<{ sourceId: string; queued: boolean }> {
  const at = ports.now();
  const url = input.url.trim();
  if (!url || url.length > MAX_LINK_LENGTH) throw new EvidenceError('source_url');
  const source: EvidenceSource = {
    id: ports.newId(),
    workspaceId,
    candidateId: input.candidateId,
    kind: input.kind ?? 'shipped_product',
    label: input.label.trim(),
    // The source keeps only an https link (checkSource); the read keeps the link as supplied.
    url: URL.parse(url)?.protocol === 'https:' ? url : null,
    blobFileId: null,
    capturedAt: at,
    checkedAt: null,
    checkMethod: null,
    synthetic: input.synthetic,
    createdAt: at,
    textFingerprint: null,
  };
  checkSource(source);
  const read: LinkRead = {
    workspaceId,
    sourceId: source.id,
    candidateId: input.candidateId,
    url,
    status: 'pending',
    title: null,
    via: input.via ?? null,
  };
  const store = ports.linkStoreFor(tx);
  const existing = await store.insertOrGet(source, read);
  if (existing) {
    // Only the candidate's own answer: a redelivered arrival or CV parse never reads a dead link again.
    const again = read.via === 'portal' && (await store.requeue(workspaceId, existing, at));
    if (again)
      await ports.publishLinkReadRequested(tx, { ...source, id: existing }, `link-read:${existing}:again:${source.id}`);
    return { sourceId: existing, queued: again };
  }
  await ports.publishLinkReadRequested(tx, source);
  return { sourceId: source.id, queued: true };
}

export function linkReadUseCases(
  p: LinkPorts &
    Pick<Ports, 'authorize' | 'peopleInReach' | 'storeFor'> & { cvStoreFor(tx: Tx): Pick<CvParseStore, 'notes'> },
) {
  const access = candidateAccess(p);
  return {
    async requestLinkRead(ctx: WorkspaceContext, input: RequestLinkReadInput): Promise<{ sourceId: string }> {
      await access.onCandidate(ctx, 'candidate.create', input.candidateId);
      const { sourceId } = await queueLinkRead(p, ctx.tx, ctx.workspaceId, input);
      return { sourceId };
    },

    async getLinkRead(ctx: WorkspaceContext, sourceId: string): Promise<LinkReadView | null> {
      await access.open(ctx, 'candidate.view');
      const found = await p.linkStoreFor(ctx.tx).find(ctx.workspaceId, sourceId);
      await access.onRecord(ctx, 'candidate.view', found?.read.candidateId, sourceId);
      if (!found) return null;
      const notes = await p.cvStoreFor(ctx.tx).notes(ctx.workspaceId, sourceId);
      return {
        status: found.read.status,
        url: found.read.url,
        label: found.source.label,
        title: found.read.title,
        notes: notes.map(({ reason, excerpt }) => ({ reason, excerpt })),
      };
    },
  };
}

export type LinkWorkerPorts = Pick<ParsePorts, 'cvStoreFor' | 'publishRecorded'> &
  Pick<Ports, 'storeFor' | 'newId' | 'now' | 'logFlagged' | 'sha1'> & {
    linkStoreFor(tx: Tx): LinkReadStore;
    fetchPage: FetchPage;
  };

/**
 * The worker job `evidence.link.read`: fetches the link behind the SSRF guard and stores the page title, one
 * Candidate-submitted item with the page text, the "Unusual content in this source" notes and the text's fingerprint
 * (flagging another applicant's near-duplicate), all in `tx`. No model reads the text here. A link the guard refuses
 * or that cannot be fetched is `not_reachable`, with nothing scored. A `failed` read runs again on a redelivery and a
 * finished one is never read twice unless `queueLinkRead` queued it again. Returns the status and the number of notes,
 * or null when there was nothing to do.
 */
// shortcut: the fetch (at most 10 s) runs inside the consumer's workspace transaction, as Document Intelligence does.
export async function readLink(
  ports: LinkWorkerPorts,
  tx: Tx,
  workspaceId: string,
  sourceId: string,
): Promise<{ status: LinkReadStatus; notes: number; bytes: number; failure: LinkFailure | null } | null> {
  const store = ports.linkStoreFor(tx);
  const found = await store.find(workspaceId, sourceId);
  if (found?.read.status !== 'pending' && found?.read.status !== 'failed') return null;
  const { source, read } = found;
  const unreachable = async (failure: LinkFailure, bytes = 0) =>
    (await store.finish(workspaceId, sourceId, 'not_reachable', { failure }))
      ? { status: 'not_reachable' as const, notes: 0, bytes, failure }
      : null;

  const page = await ports.fetchPage(read.url);
  if (!page.ok) return unreachable(page.reason);
  const bytes = Buffer.byteLength(page.html);
  const { title, text } = extractPage(page.html);
  // SAFETY: the page text is data: notes flag what is aimed at an AI, and it is cut out of what mapping reads.
  const flagged = detectUnusualContent(text);
  const fields = linkItem(text, source.label, flagged, read.via ?? null);
  if (!fields) return unreachable('empty', bytes);
  if (!(await store.finish(workspaceId, sourceId, 'read', { title }))) return null;

  const createdAt = ports.now();
  const base = { workspaceId, candidateId: source.candidateId, sourceId, createdAt };
  const item: EvidenceItem = askedItem(source, { ...fields, ...base, id: ports.newId(), synthetic: source.synthetic });
  // A page has no pages: the note is cited by the source label alone.
  const notes = flagged.map((n): SourceNote => ({
    ...base,
    id: ports.newId(),
    reason: n.reason,
    excerpt: n.excerpt,
    excerptSpan: null,
  }));
  await ports.cvStoreFor(tx).insertItems([item], notes);
  // Fingerprinting (AIV-P1-071) gets the text once: `finish` above lets only one delivery past.
  const textFingerprint = fingerprintText(text, ports.sha1);
  await store.setFingerprint(workspaceId, sourceId, textFingerprint);
  await flagCrossApplicantCopies(ports, tx, { ...source, textFingerprint });
  // Keyed by the item: a link read again after its first text was deleted is mapped and indexed again.
  await ports.publishRecorded(tx, source, [item.id], `source:${sourceId}:${item.id}`);
  return { status: 'read', notes: notes.length, bytes, failure: null };
}
