import { useMemo, useState } from 'react';
import {
  byBiggestGap,
  evidenceStats,
  nothingBacked,
  PAGE_SIZE,
  readyForNext,
  selectable,
  toggleScope,
  visibleRows,
  type EvidenceFilter,
  type EvidenceMatrixView,
  type EvidenceSort,
  type JobEvidenceData,
  type RowEvidence,
} from '../domain/jobEvidence.ts';
import { loadRowEvidence } from '../services/loadRowEvidence.ts';

/**
 * The Evidence table: every row, biggest gap first or by name, behind the status filter and the search, a page at a
 * time. Ticks last across pages; a request goes to the ticked rows the filter and search leave, and only rows not yet
 * asked can be ticked (`selectable`). An opened row reads its evidence once, on demand.
 */
export function useEvidenceMatrixController(
  data: Extract<JobEvidenceData, { status: 'ready' }>,
  load: typeof loadRowEvidence = loadRowEvidence,
): EvidenceMatrixView {
  const [filter, setFilter] = useState<EvidenceFilter>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<EvidenceSort>('gap');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<ReadonlyMap<string, RowEvidence>>(new Map());
  const all = useMemo(() => byBiggestGap(data.columns, data.rows), [data.columns, data.rows]);
  const shown = visibleRows(all, { filter, query, sort });
  const stats = evidenceStats(all);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  // A filter that leaves fewer pages shows the last one, never an empty page.
  const at = Math.min(page, pages - 1);
  const scope = shown.filter((row) => selectable(data.columns, row)).map((row) => row.personId);
  const reset =
    <T>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(0);
    };
  const read = (personId: string) => {
    setExpanded((was) => new Map(was).set(personId, { status: 'loading' }));
    void load({ candidateId: personId, jobId: data.jobId })
      .catch((): RowEvidence => ({ status: 'failed' }))
      .then((outcome) => setExpanded((was) => (was.has(personId) ? new Map(was).set(personId, outcome) : was)));
  };
  return {
    ...data,
    rows: shown.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE),
    total: shown.length,
    stats,
    filter,
    counts: {
      all: all.length,
      notAsked: stats.notAsked,
      waiting: stats.waiting,
      undelivered: stats.undelivered,
      replied: stats.replied,
    },
    onFilter: reset(setFilter),
    query,
    onQuery: reset(setQuery),
    sort,
    onSort: reset(setSort),
    page: at,
    pages,
    onPage: setPage,
    selectedRows: shown.filter((row) => selected.includes(row.personId) && scope.includes(row.personId)),
    onToggleRow: (id) => setSelected((was) => (was.includes(id) ? was.filter((s) => s !== id) : [...was, id])),
    scope: scope.length,
    onToggleScope: () => setSelected((was) => toggleScope(was, scope)),
    onClearSelection: () => setSelected([]),
    expanded,
    onExpand(personId) {
      if (!expanded.has(personId)) return read(personId);
      setExpanded((was) => {
        const next = new Map(was);
        next.delete(personId);
        return next;
      });
    },
    onRetryRow: read,
    topReady: readyForNext(data.rows),
    unbacked: nothingBacked(data.rows).length,
  };
}
