import { useMemo, useState } from 'react';
import {
  byBiggestGap,
  evidenceStats,
  inFilter,
  nothingBacked,
  readyForNext,
  type EvidenceFilter,
  type EvidenceMatrixView,
  type JobEvidenceData,
} from '../domain/jobEvidence.ts';

/** Every row, biggest gap first, behind the page's filter. A selection counts only the rows the filter shows. */
export function useEvidenceMatrixController(data: Extract<JobEvidenceData, { status: 'ready' }>): EvidenceMatrixView {
  const [filter, setFilter] = useState<EvidenceFilter>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const all = useMemo(() => byBiggestGap(data.columns, data.rows), [data.columns, data.rows]);
  const rows = all.filter((row) => inFilter(row, filter));
  const stats = evidenceStats(all);
  const shown = new Set(rows.map((row) => row.personId));
  return {
    ...data,
    rows,
    stats,
    filter,
    counts: {
      all: all.length,
      notAsked: stats.notAsked,
      waiting: stats.waiting,
      undelivered: stats.undelivered,
      replied: stats.replied,
    },
    onFilter: setFilter,
    selectedIds: selected.filter((id) => shown.has(id)),
    onSelectedIds: setSelected,
    topReady: readyForNext(data.rows),
    unbacked: nothingBacked(data.rows).length,
  };
}
