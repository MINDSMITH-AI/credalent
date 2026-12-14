import { SUGGESTIONS } from './simple.ts';
import { NO_FILTERS, type CandidateRow, type RankingFilters } from './ranking.ts';
import type { Stage } from '@credalent/intake';

// AIV-P1-496: the ranking's stage, missing-evidence and suggestion filters and its sort live in the address, so Back,
// a reload and a shared link keep them. The search text never does: it is a candidate's name (AGENTS.md 1.2).

export const SORT_COLUMNS = ['score', 'candidate', 'stage', 'upTo'] as const;
export type SortColumn = (typeof SORT_COLUMNS)[number];
export type RankingSort = { column: SortColumn; direction: 'ascending' | 'descending' };

/** The assessment's own order: highest score first. Not written to the address. */
export const DEFAULT_SORT: RankingSort = { column: 'score', direction: 'descending' };

/** "?sort=candidate" ascending, "?sort=-upTo" descending; anything else is the default. */
export function parseSort(value: string | null): RankingSort {
  const column = SORT_COLUMNS.find((c) => c === value?.replace(/^-/, ''));
  if (!column) return DEFAULT_SORT;
  return { column, direction: value?.startsWith('-') ? 'descending' : 'ascending' };
}

export const isDefaultSort = (sort: RankingSort) =>
  sort.column === DEFAULT_SORT.column && sort.direction === DEFAULT_SORT.direction;

/** What a filter's choices are: the stages and competencies the page offers; a value outside them is dropped. */
export type FilterChoices = { stages: readonly string[]; missing: readonly string[] };

/** The filters and sort from the address; the query (never in the address) is `query`. Unknown values are ignored. */
export function parseListState(
  params: { get(name: string): string | null },
  choices: FilterChoices,
  query = '',
): { filters: RankingFilters; sort: RankingSort } {
  const stage = choices.stages.find((s) => s === params.get('stage'));
  const missing = choices.missing.find((m) => m === params.get('missing'));
  const suggestion = SUGGESTIONS.find((s) => s === params.get('suggestion'));
  return {
    // `stage` is one of the offered choices, which are Stages.
    filters: {
      ...NO_FILTERS,
      query,
      stage: (stage as Stage | undefined) ?? '',
      missing: missing ?? '',
      suggestion: suggestion ?? '',
    },
    sort: parseSort(params.get('sort')),
  };
}

/** The address parameters for the filters and sort; an unset one is absent, so a plain ranking has a plain address. */
export function listParams(
  filters: RankingFilters,
  sort: RankingSort,
): Record<'stage' | 'missing' | 'suggestion' | 'sort', string | null> {
  return {
    stage: filters.stage || null,
    missing: filters.missing || null,
    suggestion: filters.suggestion || null,
    sort: isDefaultSort(sort) ? null : `${sort.direction === 'descending' ? '-' : ''}${sort.column}`,
  };
}

/**
 * The rows in the chosen order. The incoming rows are in rank order, so "Score" is that order (or its reverse); a row
 * with no figure for the column goes last either way. Stable, so ties keep their rank order.
 */
// shortcut: Stage sorts by its key, not its shown label; give it the pipeline order if recruiters ask.
export function sortRows(rows: CandidateRow[], { column, direction }: RankingSort): CandidateRow[] {
  const sign = direction === 'ascending' ? 1 : -1;
  if (column === 'score') return direction === 'descending' ? rows : rows.toReversed();
  const text = (row: CandidateRow) => (column === 'stage' ? row.stage : (row.name ?? ''));
  return rows.toSorted((a, b) => {
    if (column === 'upTo') {
      const [x, y] = [a.score?.upperBound, b.score?.upperBound];
      if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
      return sign * (x - y);
    }
    return sign * text(a).localeCompare(text(b));
  });
}
