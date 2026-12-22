import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  ALL_JOBS,
  LIVE_PAGE_SIZE,
  onSearch,
  onStage,
  onStatusTab,
  parseStage,
  parseStatusTab,
  parseTab,
  peopleOnTab,
  type PeopleData,
} from '../domain/people.ts';
import { pageCount } from '../domain/allPeople.ts';
import { replaceParamInUrl } from '../services/tabUrl.ts';

/** Candidates (all jobs): the status tab, the job and the pipeline stage from the URL, and the rows they show. */
export function usePeopleController(data: PeopleData) {
  const params = useSearchParams();
  const job = parseTab(params.get('job'), data);
  const tab = parseStatusTab(params.get('tab'));
  const stage = parseStage(params.get('stage'));
  const ofJob = peopleOnTab(data, job);
  const [query, setQuery] = useState('');
  const all = onSearch(onStage(onStatusTab(ofJob, tab), stage), query);
  // The page belongs to the filters it was chosen under: changing one starts again at the first page.
  const filters = `${job}|${tab}|${stage}|${query}`;
  const [chosen, setChosen] = useState({ filters, page: 0 });
  const pages = pageCount(all.length, LIVE_PAGE_SIZE);
  const page = Math.min(chosen.filters === filters ? chosen.page : 0, pages - 1);
  return {
    status: 'ready' as const,
    data,
    job,
    tab,
    stage,
    ofJob,
    query,
    onQueryChange: setQuery,
    rows: all.slice(page * LIVE_PAGE_SIZE, (page + 1) * LIVE_PAGE_SIZE),
    total: all.length,
    page,
    pages,
    onPage: (next: number) => setChosen({ filters, page: next }),
    onTabChange: (next: string) => replaceParamInUrl('tab', next, 'all'),
    onJobChange: (next: string) => replaceParamInUrl('job', next, ALL_JOBS),
  };
}
