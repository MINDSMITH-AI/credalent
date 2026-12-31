import type { Tx } from '@credalent/db';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import type { Provenance, SourceKind } from '../domain/evidence.ts';
import type { EvidenceItemView, Ports } from './evidence.ts';
import { candidateAccess } from './reach.ts';

// AIV-P1-162, AIV-P1-794: evidence found by its words from the top-bar search, with a PostgreSQL full-text query over each
// recorded item's source label and excerpt: no model, no index to keep, and a deleted item is gone at once. Search reads
// only what the member may see. It ranks nothing: no score, rank or stage reads it.

/** The most results the Evidence group shows. */
export const MAX_EVIDENCE_RESULTS = 5;

export type EvidenceSearchInput = {
  query: string;
  /**
   * The applications the member's jobs list. A hit is kept only for a candidate listed here, and only once
   * `candidate.view` is authorised on that application's job (job-scoped roles, ADR-005 point 6).
   */
  applications: readonly { candidateId: string; jobId: string }[];
};

/** One item found: the item's own excerpt and source label. */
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
  /** Who gave the item: a referee's or an interviewer's word is not worded as the candidate's (AIV-P2-116). */
  sourceKind: SourceKind;
};

export type SearchPorts = Pick<Ports, 'storeFor' | 'authorize' | 'candidateJob' | 'peopleInReach'> & {
  /** Every named person in the workspace (the candidates module's `workspaceNamesAsSystem`), never searched for. */
  names(tx: Tx, workspaceId: string): Promise<string[]>;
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

const wordsOf = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('en')
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * The words of the query to look for: without accents, and without the names of the workspace's people, which are not
 * content: "Sara evaluation harness" finds the harness, whoever it belongs to, and "Fatima" alone finds nothing.
 * PostgreSQL drops the stop words and stems the rest.
 */
// shortcut: the names on the records only, so a CV's other-script name, or the name of an applicant not named yet, is
// looked for as any word; add the CV names (cvNamesAsSystem) if recruiters search that way.
export function contentWords(query: string, names: readonly string[]): string {
  const skip = new Set(wordsOf(names.join(' ')));
  return wordsOf(query)
    .filter((word) => !skip.has(word))
    .join(' ');
}

export function searchUseCases({ storeFor, authorize, candidateJob, peopleInReach, names }: SearchPorts) {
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
    async searchEvidence(ctx: WorkspaceContext, input: EvidenceSearchInput): Promise<EvidenceSearchHit[]> {
      const jobOf = new Map<string, string>();
      for (const { candidateId, jobId } of input.applications)
        if (!jobOf.has(candidateId)) jobOf.set(candidateId, jobId);
      if (jobOf.size === 0) return [];
      const words = contentWords(input.query, await names(ctx.tx, ctx.workspaceId));
      if (!words) return [];
      const store = storeFor(ctx.tx);
      const found = await store.search(ctx.workspaceId, [...jobOf.keys()], words);
      // SAFETY: a recruiter in a group finds nothing that entered through a job they do not see (ADR-029 point 11).
      const hidden = await access.otherJobSources(
        ctx,
        found.map((item) => item.candidateId),
      );
      const seen = new Map<string, boolean>();
      const shown: { id: string; jobId: string }[] = [];
      for (const { id, candidateId, sourceId } of found) {
        const jobId = jobOf.get(candidateId);
        if (!jobId || hidden.has(sourceId)) continue;
        let visible = seen.get(candidateId);
        if (visible === undefined) seen.set(candidateId, (visible = await mayView(ctx, candidateId, jobId)));
        if (!visible) continue;
        shown.push({ id, jobId });
        if (shown.length === MAX_EVIDENCE_RESULTS) break;
      }
      if (shown.length === 0) return [];
      const items = new Map(
        (await store.list(ctx.workspaceId, { itemIds: shown.map((hit) => hit.id) }, null)).map((i) => [i.id, i]),
      );
      const profiles = new Map<string, EvidenceItemView[]>();
      const hits: EvidenceSearchHit[] = [];
      for (const { id, jobId } of shown) {
        const item = items.get(id);
        if (!item) continue;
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
          sourceKind: item.source.kind,
        });
      }
      return hits;
    },
  };
}
