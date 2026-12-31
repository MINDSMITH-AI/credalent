import type { Tx } from '@credalent/db';
import { ForbiddenError, JOB_SCOPED_ROLES, type WorkspaceContext } from '@credalent/workspaces';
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
   * The applications the member's jobs list. A hit is kept only for a named candidate listed here, and only once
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
  /**
   * Every named person in the workspace (the candidates module's `namedPeopleAsSystem`). Their names are never searched
   * for, and nobody else's evidence is searched: the name of an applicant not named yet is not known, so it could not be
   * left out.
   */
  namedPeople(tx: Tx, workspaceId: string): Promise<{ id: string; displayName: string }[]>;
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

export function searchUseCases({ storeFor, authorize, candidateJob, peopleInReach, namedPeople }: SearchPorts) {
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
    // shortcut: the names on the records only, so a CV's other-script name is looked for as any word; add the CV names
    // (cvNamesAsSystem) if recruiters search that way.
    async searchEvidence(ctx: WorkspaceContext, input: EvidenceSearchInput): Promise<EvidenceSearchHit[]> {
      if (input.applications.length === 0) return [];
      const people = await namedPeople(ctx.tx, ctx.workspaceId);
      const named = new Set(people.map((person) => person.id));
      const jobsOf = Map.groupBy(
        input.applications.filter((a) => named.has(a.candidateId)),
        (a) => a.candidateId,
      );
      if (jobsOf.size === 0) return [];
      // SAFETY: a hiring owner or interviewer searches only the evidence linked to the job, from its newest mapping run: a
      // whole page may open with an email or phone, and another job's note, answer or reference is not theirs to find.
      const scoped = JOB_SCOPED_ROLES.includes(ctx.role);
      const store = storeFor(ctx.tx);
      const found = await store.search(ctx.workspaceId, {
        candidateIds: [...jobsOf.keys()],
        query: input.query,
        names: people.map((person) => person.displayName),
        linkedTo: scoped ? [...new Set(input.applications.map((a) => a.jobId))] : null,
      });
      // SAFETY: a recruiter in a group finds nothing that entered through a job they do not see (ADR-029 point 11).
      const hidden = await access.otherJobSources(
        ctx,
        found.map((item) => item.candidateId),
      );
      const viewable = new Map<string, boolean>();
      const profiles = new Map<string, EvidenceItemView[]>();
      // The job's profile: recorded items with links to it, and its newest mapping run's items.
      const profileOf = async (candidateId: string, jobId: string) => {
        const key = `${candidateId} ${jobId}`;
        const profile = profiles.get(key) ?? (await store.list(ctx.workspaceId, { candidateId }, jobId));
        profiles.set(key, profile);
        return profile;
      };
      /** The first of the candidate's jobs the member may see the item on, and for a scoped member the line it quotes. */
      const placeOf = async (id: string, candidateId: string) => {
        for (const { jobId } of jobsOf.get(candidateId) ?? []) {
          const key = `${candidateId} ${jobId}`;
          const visible = viewable.get(key) ?? (await mayView(ctx, candidateId, jobId));
          viewable.set(key, visible);
          if (!visible) continue;
          if (!scoped) return { jobId, line: id };
          const linked = (await profileOf(candidateId, jobId)).find((i) => i.id === id && i.competencies.length > 0);
          if (linked) return { jobId, line: `${linked.sourceId} ${linked.provenance} ${linked.excerpt}` };
        }
        return undefined;
      };
      const shown: { id: string; jobId: string }[] = [];
      const lines = new Set<string>();
      for (const { id, candidateId, sourceId } of found) {
        if (hidden.has(sourceId)) continue;
        const place = await placeOf(id, candidateId);
        // A mapping run stores a line once for each competency it backs: shown once, or it would fill the five results, but
        // again where its status differs, so a claim or a contradiction is never hidden behind a backed copy.
        if (!place || lines.has(place.line)) continue;
        lines.add(place.line);
        shown.push({ id, jobId: place.jobId });
        if (shown.length === MAX_EVIDENCE_RESULTS) break;
      }
      if (shown.length === 0) return [];
      const items = new Map(
        (await store.list(ctx.workspaceId, { itemIds: shown.map((hit) => hit.id) }, null)).map((i) => [i.id, i]),
      );
      const hits: EvidenceSearchHit[] = [];
      for (const { id, jobId } of shown) {
        const item = items.get(id);
        if (!item) continue;
        hits.push({
          itemId: item.id,
          candidateId: item.candidateId,
          jobId,
          anchorItemId: anchorOf(item, await profileOf(item.candidateId, jobId)),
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
