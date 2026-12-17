import type { EvidenceItemView, EvidenceStore } from './evidence.ts';
import type { ReferenceView } from '../domain/reference.ts';

// Mapping writes fresh item ids. Resolve the original citation within this candidate's evidence before matching it again.
export async function referenceTargets(store: EvidenceStore, workspaceId: string, candidateId: string, jobId: string) {
  const references = await store.references(workspaceId, candidateId, jobId);
  if (!references.length) return [];
  const itemIds = references.flatMap((r) => r.claims.map((c) => c.itemId));
  const originals = await store.list(workspaceId, { candidateId, itemIds }, null);
  const byId = new Map(originals.map((i) => [i.id, i]));
  return references.map(({ claims, ...r }) => ({
    ...r,
    claims: claims.flatMap(({ itemId, answer }) => {
      const item = byId.get(itemId);
      if (!item) return [];
      const competencies = item.competencies.filter((c) => c.jobId === jobId).map((c) => c.competencyId);
      return [{ itemId, answer, competencies, sourceId: item.sourceId, excerpt: item.excerpt }];
    }),
  }));
}

export function referenceViews(
  references: Awaited<ReturnType<typeof referenceTargets>>,
  current: EvidenceItemView[],
): ReferenceView[] {
  return references.map(({ claims, ...r }) => ({
    ...r,
    claims: claims.map(({ itemId, answer, sourceId, excerpt, competencies }) => {
      const matches = current.filter(
        (i) =>
          i.sourceId === sourceId &&
          i.excerpt === excerpt &&
          i.competencies.some((c) => competencies.includes(c.competencyId)),
      );
      return { itemId: matches.length === 1 ? (matches[0]?.id ?? itemId) : itemId, answer, excerpt };
    }),
  }));
}
