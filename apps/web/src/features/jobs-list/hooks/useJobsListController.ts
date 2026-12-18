import { useSearchParams } from 'next/navigation';
import { filterCounts, filterJobs, parseFilter, type JobFilter, type JobRow } from '../domain/jobsList.ts';
import { replaceInUrl } from '../services/filterUrl.ts';

/** The Jobs list: the tab from the URL, the rows it shows, and each tab's count. */
export function useJobsListController(rows: JobRow[]) {
  const params = useSearchParams();
  const filter = parseFilter(params.get('filter'));
  return {
    status: 'ready' as const,
    filter,
    counts: filterCounts(rows),
    rows: filterJobs(rows, filter),
    onFilterChange: (next: JobFilter) => replaceInUrl(next === 'active' ? '' : next),
  };
}
