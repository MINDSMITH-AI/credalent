import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
 * The Evidence list and panel: every row, biggest gap first or by name, behind the status filter and the search, a
 * page at a time. Ticks last across pages; a request goes to the ticked rows the filter and search leave, and only
 * rows not yet asked can be ticked (`selectable`). The chosen candidate (the first of the page until one is chosen)
 * reads its evidence once, on demand.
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
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [read, setRead] = useState<ReadonlyMap<string, RowEvidence>>(new Map());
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
      // The chosen candidate may no longer be listed: back to the list, never an empty detail screen.
      setDetailOpen(false);
    };
  const rows = shown.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE);
  const active = rows.find((row) => row.personId === activeId) ?? rows[0] ?? null;
  const activeKey = active?.personId;
  const requested = useRef(new Set<string>());
  const fetchEvidence = useCallback(
    (personId: string) =>
      void load({ candidateId: personId, jobId: data.jobId })
        .catch((): RowEvidence => ({ status: 'failed' }))
        .then((outcome) => setRead((was) => new Map(was).set(personId, outcome))),
    [load, data.jobId],
  );
  // The first read of a chosen candidate; nothing is set until it answers, so "not read yet" shows as loading.
  useEffect(() => {
    if (!activeKey || requested.current.has(activeKey)) return;
    requested.current.add(activeKey);
    fetchEvidence(activeKey);
  }, [activeKey, fetchEvidence, requested]);
  return {
    ...data,
    rows,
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
    active,
    onActive: setActiveId,
    onOpen(personId) {
      setActiveId(personId);
      setDetailOpen(true);
    },
    // Only while the chosen candidate is still listed (a send can move them out of the filter): never another's detail.
    detailOpen: detailOpen && rows.some((row) => row.personId === activeId),
    onBack: () => setDetailOpen(false),
    evidence: activeKey ? (read.get(activeKey) ?? { status: 'loading' }) : undefined,
    onRetryRow(personId) {
      setRead((was) => {
        const next = new Map(was);
        next.delete(personId);
        return next;
      });
      fetchEvidence(personId);
    },
    topReady: readyForNext(data.rows),
    unbacked: nothingBacked(data.rows).length,
  };
}
