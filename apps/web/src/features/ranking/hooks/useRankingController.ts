import type { Route } from 'next';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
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
import { assessedRows, countedAssessed, suggestionCounts } from '../domain/simple.ts';
import { listParams, parseListState, sortRows, type RankingSort } from '../domain/listState.ts';
import { pageCount, pageOf } from '../domain/review.ts';
import { replaceListInUrl, replaceSelectedInUrl, revealRankedRow } from '../services/selectionUrl.ts';

// The search text is a candidate's name, so it is in neither the address nor browser storage (AGENTS.md 1.2). It is
// kept in memory per job, so Back from a profile restores it (AIV-P1-496).
// shortcut: lost on a reload or a new tab; keep it longer only with a rule change that allows storing it.
const searches = new Map<string, string>();
/** For tests: what the page remembers outlives a render, as it does across a Back. */
export const forgetSearches = () => searches.clear();

/**
 * The ranked table's search, filters and Columns menu. The rows arrive whole from the server; filtering happens here.
 * The table lists every assessed candidate and the not yet assessed are named apart, so each count is one number
 * (AIV-P1-322): the heading, "Select all", the chart's "of N" and the footer's "Showing N of M". The selection (AIV-P1-036) is client state, read from the URL once and mirrored to
 * it, so it survives the filters, "Show all" and a reload; it is offered only when the server allows a bulk action.
 */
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
  const selectedIds = parseSelected(picked, liveRows(allRows));
  // The stage, missing-evidence and suggestion filters and the sort come from the address (AIV-P1-496); "?stage=interview"
  // is the Decision panel's link (AIV-P1-477). A value the page does not offer is dropped.
  const removedAny = removedRows(allRows).length > 0;
  const [{ filters, sort }, setList] = useState(() =>
    parseListState(
      params,
      {
        stages: [
          ...stageOptions(assessedRows(liveRows(allRows))).map((o) => o.value),
          'interview',
          ...(removedAny ? ['removed'] : []),
        ],
        missing: competencies ?? missingOptions(liveRows(allRows)),
      },
      searches.get(jobId) ?? '',
    ),
  );
  // The review table's page (from 0): client state, back to the first page whenever the filters or sort change.
  // shortcut: the page is component state, so Back from a profile returns to page 1; put it in the URL beside the list params if recruiters ask.
  const [pageAsked, setPage] = useState(0);
  const setListState = (next: { filters: RankingFilters; sort: RankingSort }) => {
    setList(next);
    setPage(0);
    if (next.filters.query) searches.set(jobId, next.filters.query);
    else searches.delete(jobId);
    replaceListInUrl(listParams(next.filters, next.sort));
  };
  const [hidden, setHidden] = useState<HideableColumn[]>([...HIDDEN_BY_DEFAULT]);
  const [panelId, setPanelId] = useState<string | null>(null);
  // A removed application leaves the list, its counts and the chart until "Stage: Removed" shows it (AIV-P1-465); the
  // assessment's order stays, and the rows still on the job are numbered again (`onJobRanking`).
  const removed = removedRows(allRows);
  const rows = liveRows(allRows);
  const top = bulkActions.includes('compare') ? topRanked(rows) : null;
  // A row with no evidence to score was assessed too (AIV-P1-325): it is in the table, "Not yet scored".
  const assessed = assessedRows(rows);
  const shown = sortRows(
    filters.stage === 'removed' ? filterRows(removed, filters) : filterRows(assessed, filters),
    sort,
  );
  const page = pageOf(shown, pageAsked);
  const select = (ids: string[]) => {
    setPicked(ids.join(','));
    replaceSelectedInUrl(ids);
  };
  const assessing = inProgress(rows);
  // While a CV is read or assessed, the page refreshes itself until it is scored (AIV-P1-165 §7).
  useLiveRefresh(assessing > 0);
  // The header is read just before the list in one refresh, so the last score can be in one and not in the other: once
  // nobody is being assessed, both are read once more (AIV-P1-782).
  const wasAssessing = useRef(false);
  useEffect(() => {
    if (wasAssessing.current && assessing === 0) router.refresh();
    wasAssessing.current = assessing > 0;
  }, [assessing, router]);
  return {
    status: 'ready' as const,
    jobId,
    awaitingRubric,
    canExport,
    total: rows.length,
    // Of every row, not the filtered ones: the banner is about how the whole ranking was ordered (AIV-P1-165 §9).
    orderBasis: orderBasis(rows),
    claimsBand: claimsBandOf(rows),
    /** Rows in the ranked table. */
    assessed: assessed.length,
    /** The heading's and the footer's "N assessed". */
    counted: countedAssessed(rows),
    /** Listed in the table and not in that count (`isCounted`). */
    uncounted: assessed.length - countedAssessed(rows),
    /** Not assessed yet: named under the table with "Assess fully", never dropped (AGENTS.md 1.5). */
    notAssessed: rows.filter((row) => !row.score && !row.noEvidence),
    assessing,
    /** Simple mode (AIV-P1-263): each suggestion's count over every scored row, for the filter and the summary. */
    counts: suggestionCounts(rows),
    /** The person whose details row is open in the table (AIV-P1-510); none until one is opened. */
    panelId: rows.some((row) => row.personId === panelId) ? panelId : null,
    onPanelChange(personId: string | null) {
      setPanelId(personId);
      if (personId) revealRankedRow(personId);
    },
    /** The rows of the page shown, in the order chosen. */
    rows: page.rows,
    /** Every assessed row the filters match, across pages: the footer's "Showing N of M" and the stage chart. */
    matching: shown,
    page: page.page,
    pages: pageCount(shown.length),
    /** Where the page starts in `matching`, for "Showing 26–50 of 60". */
    from: page.from,
    onPageChange: setPage,
    filters,
    onFiltersChange: (change: Partial<RankingFilters>) => setListState({ filters: { ...filters, ...change }, sort }),
    /** "Clear filters" on the empty result; the sort stays. */
    onClearFilters: () => setListState({ filters: NO_FILTERS, sort }),
    sort,
    onSortChange: (next: RankingSort) => setListState({ filters, sort: next }),
    stages: [...stageOptions(assessed), ...(removed.length > 0 ? [{ value: 'removed' as const }] : [])],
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
            onSelectedIdsChange: select,
            /** Selected rows not on the page shown (another page, or hidden by the filters): the bar says so. */
            notShown: selectedIds.filter((id) => !page.rows.some((row) => row.id === id)).length,
            /** "Select all N matching": every row the filters match, on every page, keeping what is ticked already. */
            onSelectMatching() {
              select([...new Set([...selectedIds, ...shown.map((row) => row.id)])]);
            },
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
