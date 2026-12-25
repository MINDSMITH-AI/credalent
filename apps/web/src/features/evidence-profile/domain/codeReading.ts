import type { CodeReadingView } from '@credalent/evidence';
import type { EvidenceItemView, Strength, Provenance } from '@credalent/evidence';
import type { CompetencyGuide } from '@credalent/jobs';

/** One cited place of a code reading, linking to those lines at the commit on GitHub. */
export type ReadingFinding = {
  key: string;
  observation: string;
  /** The file's name, without its folders. */
  file: string;
  startLine: number;
  endLine: number;
  href: string;
  excerpt: string;
};

/** The code reading of one repository for one competency (AIV-P1-195). */
export type ReadingView = { sourceId: string; repository: string } & (
  | { state: 'failed' | 'reading' | 'budget' | 'too_little' | 'no_files' }
  | {
      state: 'read';
      level: number;
      /** The highest anchored level the reading reaches (level 1 below 3), and what that looks like in code. */
      anchor: { level: 1 | 3 | 5; text: string } | null;
      /** From the reading's evidence item; null when the profile's evidence does not hold it. */
      standing: { strength: Strength; provenance: Provenance } | null;
      findings: ReadingFinding[];
      filesRead: number;
      filesEligible: number;
      commit: string;
      limit: string;
    }
);

const anchorLevelOf = (level: number) => (level >= 5 ? 5 : level >= 3 ? 3 : 1);

/** `url/blob/<sha>/<path>#L41-L44`, each path segment encoded. */
const linesLink = (url: string, sha: string, path: string, start: number, end: number) =>
  `${url}/blob/${sha}/${path.split('/').map(encodeURIComponent).join('/')}#L${start}-L${end}`;

/** The readings by competency id, in the order the module lists them. */
export function codeReadingViews(
  readings: readonly CodeReadingView[],
  guides: ReadonlyMap<string, CompetencyGuide>,
  evidence: readonly EvidenceItemView[],
): Record<string, ReadingView[]> {
  const items = new Map(evidence.map((item) => [item.id, item]));
  const out: Record<string, ReadingView[]> = {};
  for (const r of readings) {
    const base = { sourceId: r.sourceId, repository: r.repository };
    const view = ((): ReadingView => {
      if (r.status === 'pending') return { ...base, state: 'reading' };
      if (r.status === 'failed' || r.status === 'budget') return { ...base, state: r.status };
      if (r.status === 'not_enough_code' || r.level === null)
        return { ...base, state: r.filesEligible === 0 ? 'no_files' : 'too_little' };
      const at = anchorLevelOf(r.level);
      const anchors = guides.get(r.competencyId)?.anchors;
      const item = r.itemId === null ? undefined : items.get(r.itemId);
      return {
        ...base,
        state: 'read',
        level: r.level,
        anchor: anchors ? { level: at, text: anchors[at].join('; ') } : null,
        standing: item ? { strength: item.strength, provenance: item.provenance } : null,
        findings: r.findings.map((f) => ({
          key: `${r.sourceId}:${f.path}:${f.startLine}-${f.endLine}:${f.anchorLevel}`,
          observation: f.observation,
          file: f.path.split('/').at(-1) ?? f.path,
          startLine: f.startLine,
          endLine: f.endLine,
          href: linesLink(r.url, r.commitSha, f.path, f.startLine, f.endLine),
          excerpt: f.excerpt,
        })),
        filesRead: r.filesRead,
        filesEligible: r.filesEligible,
        commit: r.commitSha.slice(0, 7),
        limit: r.limit ?? '',
      };
    })();
    (out[r.competencyId] ??= []).push(view);
  }
  return out;
}
