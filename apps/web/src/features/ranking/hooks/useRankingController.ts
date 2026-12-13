import type { Route } from 'next';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useLiveRefresh } from '@/features/evidence-profile';
import { claimsBandOf, orderBasis } from '../domain/order.ts';
import {
  HIDDEN_BY_DEFAULT,
  NO_FILTERS,
  filterRows,
  inProgress,
  liveRows,
  missingOptions,
  removedRows,
  stageOptions,
  topRanked,
  type HideableColumn,
  type RankingData,
  type RankingFilters,
} from '../domain/ranking.ts';
import { compareHref } from '@/features/compare/domain/compare.ts';
import { messageHref } from '@/features/message-candidates/domain/message.ts';
import { compareState, parseSelected } from '../domain/selection.ts';
import { assessedRows, suggestionCounts } from '../domain/simple.ts';
import { replaceSelectedInUrl, revealRankedRow } from '../services/selectionUrl.ts';

/**
 * The ranked table's search, filters and Columns menu. The rows arrive whole from the server; filtering happens here.
 * The table lists every assessed candidate and the not yet assessed are named apart, so each count is one number
 * (AIV-P1-322): the heading, "Select all", the chart's "of N" and the footer's "Showing N of M". The selection (AIV-P1-036) is client state, read from the URL once and mirrored to
 * it, so it survives the filters, "Show all" and a reload; it is offered only when the server allows a bulk action.
 */
// shortcut: filters live in state, not the URL; move them to the URL if recruiters ask to link a filtered ranking.
export function useRankingController({
  jobId,
  awaitingRubric,
  rows: allRows,
  bulkActions,
  competencies,
  canExport,
}: RankingData) {
  const router = useRouter();
  // Read once: useSearchParams does not follow the URL while a server refresh is in flight, so a tick read back from
  // it would not show, and the next tick would start from the stale selection (AIV-P1-149).
  const params = useSearchParams();
  const [picked, setPicked] = useState(params.get('selected'));
  const stageParam = params.get('stage');
  const selectedIds = parseSelected(picked, liveRows(allRows));
  // "?stage=interview" (AIV-P1-477): the Decision panel's link opens the ranking on the people chosen for interview.
  const [filters, setFilters] = useState<RankingFilters>(() =>
    stageParam === 'interview' ? { ...NO_FILTERS, stage: 'interview' } : NO_FILTERS,
  );
  const [hidden, setHidden] = useState<HideableColumn[]>([...HIDDEN_BY_DEFAULT]);
  const [panelId, setPanelId] = useState<string | null>(null);
  // A removed application leaves the list, its counts and the chart until "Stage: Removed" shows it (AIV-P1-465); the
  // assessment's order stays, and the rows still on the job are numbered again (`onJobRanking`).
  const removed = removedRows(allRows);
  const rows = liveRows(allRows);
  const top = bulkActions.includes('compare') ? topRanked(rows) : null;
  // A row with no evidence to score was assessed too (AIV-P1-325): it is in the table, "Not yet scored".
  const assessed = assessedRows(rows);
  const shown = filters.stage === 'removed' ? filterRows(removed, filters) : filterRows(assessed, filters);
  const assessing = inProgress(rows);
  // While a CV is read or assessed, the page refreshes itself until it is scored (AIV-P1-165 §7).
  useLiveRefresh(assessing > 0);
  return {
    status: 'ready' as const,
    jobId,
    awaitingRubric,
    canExport,
    total: rows.length,
    // Of every row, not the filtered ones: the banner is about how the whole ranking was ordered (AIV-P1-165 §9).
    orderBasis: orderBasis(rows),
    claimsBand: claimsBandOf(rows),
    assessed: assessed.length,
    /** Not assessed yet: named under the table with "Run first pass", never dropped (AGENTS.md 1.5). */
    notAssessed: rows.filter((row) => !row.score && !row.noEvidence),
    assessing,
    /** Simple mode (AIV-P1-263): each suggestion's count over every scored row, for the filter and the summary. */
    counts: suggestionCounts(rows),
    /** The person whose detail is open in the ranked list (AIV-P1-510); none until one is opened. */
    panelId: rows.some((row) => row.personId === panelId) ? panelId : null,
    onPanelChange(personId: string | null) {
      setPanelId(personId);
      if (personId) revealRankedRow(personId);
    },
    rows: shown,
    filters,
    onFiltersChange: (change: Partial<RankingFilters>) => setFilters({ ...filters, ...change }),
    stages: [...stageOptions(assessed), ...(removed.length > 0 ? (['removed'] as const) : [])],
    // Every competency of the approved rubric, not only those someone misses (AIV-P1-278).
    missingChoices: competencies ?? missingOptions(rows),
    hidden,
    onToggleColumn: (column: HideableColumn) =>
      setHidden(hidden.includes(column) ? hidden.filter((c) => c !== column) : [...hidden, column]),
    /** "Compare top 3" (AIV-P1-165 §9): opens the comparison of the three highest ranked; null while it is not offered. */
    // compareHref builds the path from opaque ids, which typed routes cannot check.
    compareTopHref: top && (compareHref(jobId, top) as Route),
    // No bulk action reaches a removed application: it is off the job (AIV-P1-465).
    selection:
      bulkActions.length > 0 && filters.stage !== 'removed'
        ? {
            selectedIds,
            onSelectedIdsChange(ids: string[]) {
              setPicked(ids.join(','));
              replaceSelectedInUrl(ids);
            },
            /** Selected rows the filters do not show: the bar says so. */
            notShown: selectedIds.filter((id) => !shown.some((row) => row.id === id)).length,
            compare: bulkActions.includes('compare') ? compareState(selectedIds.length) : null,
            // compareHref builds the path from opaque ids, which typed routes cannot check.
            onCompare: () =>
              router.push(
                compareHref(
                  jobId,
                  rows.filter((row) => selectedIds.includes(row.id)).map((row) => row.personId),
                ) as Route,
              ),
            // messageHref builds the path from opaque application ids, which typed routes cannot check.
            onMessage: bulkActions.includes('message')
              ? () => router.push(messageHref(jobId, { selected: selectedIds }) as Route)
              : null,
          }
        : null,
  };
}
