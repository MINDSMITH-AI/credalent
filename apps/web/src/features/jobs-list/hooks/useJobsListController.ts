import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { filterCounts, filterJobs, JOBS_PAGE, parseFilter, type JobFilter, type JobRow } from '../domain/jobsList.ts';
import { replaceInUrl } from '../services/filterUrl.ts';

/** The Jobs list: the tab from the URL, the page of rows it shows (10 a page), and each tab's count. */
export function useJobsListController(rows: JobRow[]) {
  const params = useSearchParams();
  const filter = parseFilter(params.get('filter'));
  const shown = filterJobs(rows, filter);
  // The page belongs to the tab it was chosen under: changing the tab starts again at the first page.
  const [chosen, setChosen] = useState({ filter, page: 0 });
  const pages = Math.max(1, Math.ceil(shown.length / JOBS_PAGE));
  const page = Math.min(chosen.filter === filter ? chosen.page : 0, pages - 1);
  return {
    status: 'ready' as const,
    filter,
    counts: filterCounts(rows),
    rows: shown.slice(page * JOBS_PAGE, (page + 1) * JOBS_PAGE),
    total: shown.length,
    page,
    pages,
    onPage: (next: number) => setChosen({ filter, page: next }),
    onFilterChange: (next: JobFilter) => replaceInUrl(next === 'active' ? '' : next),
  };
}
