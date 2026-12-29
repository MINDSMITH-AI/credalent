import { AiUnavailable, BudgetExceeded, type Identifiers } from '@credalent/ai';
import type { Tx } from '@credalent/db';
import type { Steps } from '@credalent/db/consumer';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import type { Provenance } from '../domain/evidence.ts';
import type { EvidenceItemView, Ports } from './evidence.ts';
import { candidateAccess } from './reach.ts';

// AIV-P1-162: evidence found by meaning from the top-bar search. Each recorded item's source label and excerpt is
// indexed after its source commits (`indexEvidence`, the `evidence.search.index` job); @credalent/ai redacts the
// candidate's identifiers before anything is embedded. A hit is shown only when it holds every word of the query
// (`matchesAllTerms`), so evidence search is a keyword match among the nearest vectors. Search reads only what the member may see. It ranks nothing:
// no score, rank or stage reads it.

/** The vectors' owner module in `search.chunk`. */
export const SEARCH_OWNER = 'evidence';
/** The most results the Evidence group shows. */
export const MAX_EVIDENCE_RESULTS = 5;
/** Hits read before the job filter, so up to MAX_EVIDENCE_RESULTS can survive it; search clamps to 20. */
const OVERFETCH = 20;

export type EvidenceSearchInput = {
  query: string;
  /**
   * The applications the member's jobs list. A hit is kept only for a candidate listed here, and only once
   * `candidate.view` is authorised on that application's job (job-scoped roles, ADR-005 point 6).
   */
  applications: readonly { candidateId: string; jobId: string }[];
};

/** One item found: the item's own excerpt and source label, never the redacted text that was embedded. */
export type EvidenceSearchHit = {
  itemId: string;
  candidateId: string;
  /** The job the hit was authorised on, which its profile link opens. */
  jobId: string;
  /**
   * The item the job's evidence profile shows for the hit: the hit itself when it is linked to the job's competencies,
   * else an item of the job's newest mapping run cited from the same source; null when neither is on the profile yet.
   */
  anchorItemId: string | null;
  label: string;
  excerpt: string;
  provenance: Provenance;
};

/** `unavailable`: the model could not embed the query (AiUnavailable) or the workspace's AI budget is spent. */
export type EvidenceSearchResult = { status: 'found'; hits: EvidenceSearchHit[] } | { status: 'unavailable' };

/** Search over `search.chunk` and the names to redact; absent when the app has no model, so search is unavailable. */
export type EvidenceSearch = {
  /** `@credalent/ai/search`'s `searchSimilar`, which redacts `names`, every email and phone before it embeds. */
  searchSimilar(
    workspaceId: string,
    query: string,
    options: { ownerModule: string; limit: number; names: readonly string[] },
  ): Promise<{ ownerId: string }[]>;
  /** Every named person in the workspace (the candidates module's `workspaceNamesAsSystem`). */
  names(tx: Tx, workspaceId: string): Promise<string[]>;
};

export type SearchPorts = Pick<Ports, 'storeFor' | 'authorize' | 'candidateJob' | 'peopleInReach'> & {
  search?: EvidenceSearch;
};

/**
 * The item the profile's cards show for `item`: itself when linked to the job, else one cited from its source, first
 * one quoting the same words (a CV is one source with many claims), else any.
 */
const anchorOf = (item: EvidenceItemView, profile: readonly EvidenceItemView[]) => {
  const onCard = profile.filter((i) => i.competencies.length > 0);
  const fromSource = onCard.filter((i) => i.sourceId === item.sourceId);
  const quoting = fromSource.find((i) => i.excerpt.includes(item.excerpt) || item.excerpt.includes(i.excerpt));
  return (onCard.find((i) => i.id === item.id) ?? quoting ?? fromSource[0])?.id ?? null;
};

const STOP_WORDS = ['a', 'an', 'and', 'at', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with'];

const termsOf = (text: string) =>
  (
    text
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLocaleLowerCase('en')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).map((word) => word.replace(/(?:ing|ed|es|s)$/u, (end) => (word.length - end.length >= 3 ? '' : end)));

/**
 * Whether every word of the query occurs in `text` after light stemming ("evaluations" finds "eval"): a word of four
 * letters or more matches a word that starts with it or that it starts with; a shorter word must match exactly. The
 * nearest vectors always exist, so this is what makes an unrelated query find nothing.
 */
// shortcut: a suffix strip and a prefix rule (loose: "postgres" matches "post"), English only, applied to the 20 nearest
// vectors (OVERFETCH) so an item outside them is missed; a PostgreSQL full-text query in the store when the pilot's
// queries need typo or Arabic handling or recall on a large workspace.
export function matchesAllTerms(query: string, text: string, names: readonly string[] = []): boolean {
  const words = termsOf(text);
  // Stop words and the workspace's own people's names are not content: a name never occurs in an excerpt (names are
  // redacted before embedding), so "Sara evaluation harness" must find the harness, and "Fatima" alone finds no evidence.
  const skip = new Set([...STOP_WORDS, ...termsOf(names.join(' '))]);
  const terms = termsOf(query).filter((term) => !skip.has(term));
  return (
    terms.length > 0 &&
    terms.every((term) =>
      words.some(
        (word) =>
          word === term ||
          (Math.min(word.length, term.length) >= 4 && (word.startsWith(term) || term.startsWith(word))),
      ),
    )
  );
}

export function searchUseCases({ storeFor, authorize, candidateJob, peopleInReach, search }: SearchPorts) {
  const access = candidateAccess({ authorize, peopleInReach, storeFor });
  const mayView = async (ctx: WorkspaceContext, candidateId: string, jobId: string) => {
    try {
      await authorize(ctx, 'candidate.view', (await candidateJob(ctx, candidateId, jobId)) ?? undefined);
      return true;
    } catch (error) {
      if (error instanceof ForbiddenError) return false;
      throw error;
    }
  };
  return {
    async searchEvidence(ctx: WorkspaceContext, input: EvidenceSearchInput): Promise<EvidenceSearchResult> {
      const jobOf = new Map<string, string>();
      for (const { candidateId, jobId } of input.applications)
        if (!jobOf.has(candidateId)) jobOf.set(candidateId, jobId);
      // A member who sees no applicant finds no evidence, and nothing is embedded.
      if (jobOf.size === 0) return { status: 'found', hits: [] };
      if (!search) return { status: 'unavailable' };
      let found: { ownerId: string }[];
      // Every name in the workspace, not only the member's applicants: no name a query holds reaches the model.
      // shortcut: the names on the records only, so a query typed as a CV's other-script name is embedded as typed; add the
      // CV names (cvNamesAsSystem) if recruiters search that way.
      const names = await search.names(ctx.tx, ctx.workspaceId);
      try {
        found = await search.searchSimilar(ctx.workspaceId, input.query, {
          ownerModule: SEARCH_OWNER,
          limit: OVERFETCH,
          names,
        });
      } catch (error) {
        if (error instanceof AiUnavailable || error instanceof BudgetExceeded) return { status: 'unavailable' };
        throw error;
      }
      // A long item has several chunks: each item once, at its nearest chunk.
      const ids = [...new Set(found.map((hit) => hit.ownerId))];
      if (ids.length === 0) return { status: 'found', hits: [] };
      const store = storeFor(ctx.tx);
      const items = new Map((await store.list(ctx.workspaceId, { itemIds: ids }, null)).map((item) => [item.id, item]));
      // SAFETY: a recruiter in a group finds nothing that entered through a job they do not see (ADR-029 point 11).
      const hidden = await access.otherJobSources(
        ctx,
        [...items.values()].map((item) => item.candidateId),
      );
      const seen = new Map<string, boolean>();
      const profiles = new Map<string, EvidenceItemView[]>();
      const hits: EvidenceSearchHit[] = [];
      for (const id of ids) {
        const item = items.get(id);
        const jobId = item && jobOf.get(item.candidateId);
        if (
          !item ||
          !jobId ||
          hidden.has(item.sourceId) ||
          !matchesAllTerms(input.query, `${item.source.label} ${item.excerpt}`, names)
        )
          continue;
        let visible = seen.get(item.candidateId);
        if (visible === undefined) seen.set(item.candidateId, (visible = await mayView(ctx, item.candidateId, jobId)));
        if (!visible) continue;
        // The job's profile: recorded items with links to it, and its newest mapping run's items.
        let profile = profiles.get(item.candidateId);
        if (!profile)
          profiles.set(
            item.candidateId,
            (profile = await store.list(ctx.workspaceId, { candidateId: item.candidateId }, jobId)),
          );
        hits.push({
          itemId: item.id,
          candidateId: item.candidateId,
          jobId,
          anchorItemId: anchorOf(item, profile),
          label: item.source.label,
          excerpt: item.excerpt,
          provenance: item.provenance,
        });
        if (hits.length === MAX_EVIDENCE_RESULTS) break;
      }
      return { status: 'found', hits };
    },
  };
}

export type IndexPorts = Pick<Ports, 'storeFor'> & {
  /** The candidate's identifiers to redact; undefined when there is no such person, so nothing is sent. */
  identifiers(tx: Tx, workspaceId: string, candidateId: string): Promise<Identifiers | undefined>;
  /** `@credalent/ai/search`'s `indexDocument`, which redacts `identifiers` before it embeds. */
  indexDocument(
    workspaceId: string,
    ownerModule: string,
    ownerId: string,
    text: string,
    identifiers: Identifiers,
    guard: (tx: Tx) => Promise<boolean>,
  ): Promise<boolean>;
  /** Locks the item until commit; false when it is gone (a deletion won), so its vectors are not written (AIV-P1-575). */
  holdItem(tx: Tx, workspaceId: string, itemId: string): Promise<boolean>;
};

/**
 * Indexes the recorded items for search: each item's source label and excerpt, under its candidate's identifiers.
 * Idempotent (unchanged text reuses its vectors), so a redelivery costs nothing. Returns how many were written (an item deleted meanwhile is not counted).
 * Throws what `indexDocument` throws (AiUnavailable, BudgetExceeded) for the caller to retry or end. The index embeds and
 * writes with no transaction of this one's open (AIV-P1-552): `read` closes first.
 */
export async function indexEvidence(
  ports: IndexPorts,
  read: Steps['read'],
  workspaceId: string,
  itemIds: readonly string[],
): Promise<number> {
  if (itemIds.length === 0) return 0;
  const identifiers = new Map<string, Identifiers | undefined>();
  const items = await read(async (tx) => {
    const found = await ports.storeFor(tx).list(workspaceId, { itemIds }, null);
    // The item's own candidate, not the event's: a duplicate merge (AIV-P1-018) may have moved the item since.
    for (const candidateId of new Set(found.map((item) => item.candidateId)))
      identifiers.set(candidateId, await ports.identifiers(tx, workspaceId, candidateId));
    return found;
  });
  let indexed = 0;
  for (const item of items) {
    const own = identifiers.get(item.candidateId);
    if (!own) continue;
    // A deleted item is skipped, not an error: the job ends and its other items are still indexed.
    const written = await ports.indexDocument(
      workspaceId,
      SEARCH_OWNER,
      item.id,
      `${item.source.label}\n${item.excerpt}`,
      own,
      (tx) => ports.holdItem(tx, workspaceId, item.id),
    );
    if (written) indexed++;
  }
  return indexed;
}
