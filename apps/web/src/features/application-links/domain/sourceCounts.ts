import type { Source } from '@credalent/intake';

/** A job's applications by source (AIV-P3-018): `total` counts each application once; a source counts every application that arrived through it. */
export type SourceCounts = { total: number; bySource: Partial<Record<Source, number>> };

// LinkedIn and the careers page always show, even at zero: a real zero, never a missing figure.
const ALWAYS: Source[] = ['linkedin', 'careers_page'];

/** The rows to draw: the two link sources first, then any other source that has applications. */
export const sourceRows = ({ bySource }: SourceCounts): { source: Source; count: number }[] => {
  const others = (Object.keys(bySource) as Source[]).filter((s) => !ALWAYS.includes(s) && (bySource[s] ?? 0) > 0);
  return [...ALWAYS, ...others].map((source) => ({ source, count: bySource[source] ?? 0 }));
};
