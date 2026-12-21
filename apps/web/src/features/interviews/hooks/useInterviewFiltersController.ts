import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  FILTER_KEYS,
  hasFilters,
  parseFilters,
  parseTab,
  type Filters,
  type Scope,
  type Tab,
} from '../domain/filters.ts';
import { clearFiltersInUrl, replaceParamInUrl } from '../services/calendarPage.ts';

/**
 * The global Interviews page's tab and filters (AIV-P1-713). The tab and the job, interviewer, round and status filters
 * are ids and fixed values in the URL, so a refresh or a link keeps them and the scorecard's origin token carries them.
 * The candidate search is state in this component only: never in the URL, in browser storage or in the origin.
 */
export function useInterviewFiltersController(scope: Scope = 'all') {
  const params = useSearchParams();
  const filters = parseFilters(params);
  // shortcut: the search is not kept when a scorecard is opened and the member returns (it may never be in the URL or
  // storage, AGENTS.md 1.2); keep it in memory across the return if people ask.
  const [search, setSearch] = useState('');
  return {
    filters,
    search,
    tab: parseTab(params.get('tab'), scope),
    active: hasFilters(filters, search),
    onTab: (tab: Tab) => replaceParamInUrl('tab', tab),
    onFilter: (key: keyof Filters, value: string) => replaceParamInUrl(key, value || null),
    onSearch: setSearch,
    onClear: () => {
      clearFiltersInUrl(FILTER_KEYS);
      setSearch('');
    },
  };
}
