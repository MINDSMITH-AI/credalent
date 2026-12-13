import { useSearchParams } from 'next/navigation';
import {
  ALL_JOBS,
  onStage,
  onStatusTab,
  parseStage,
  parseStatusTab,
  parseTab,
  peopleOnTab,
  type PeopleData,
} from '../domain/people.ts';
import { replaceParamInUrl } from '../services/tabUrl.ts';

/** Candidates (all jobs): the status tab, the job and the pipeline stage from the URL, and the rows they show. */
export function usePeopleController(data: PeopleData) {
  const params = useSearchParams();
  const job = parseTab(params.get('job'), data);
  const tab = parseStatusTab(params.get('tab'));
  const stage = parseStage(params.get('stage'));
  const ofJob = peopleOnTab(data, job);
  return {
    status: 'ready' as const,
    data,
    job,
    tab,
    stage,
    ofJob,
    rows: onStage(onStatusTab(ofJob, tab), stage),
    onTabChange: (next: string) => replaceParamInUrl('tab', next, 'all'),
    onJobChange: (next: string) => replaceParamInUrl('job', next, ALL_JOBS),
  };
}
