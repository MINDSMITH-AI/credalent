'use client';

import { JobsList, type JobsListProps } from '@/features/public-jobs/components/JobsList.tsx';
import { useJobFiltersController } from '@/features/public-jobs/hooks/useJobFiltersController.ts';

import { useBrowseController } from '@/features/public-jobs/hooks/useBrowseController.ts';

export function PublicJobs(props: Omit<JobsListProps, 'onFilterChange' | 'pending'>) {
  const controller = useJobFiltersController(props.q, { family: props.family, city: props.city });
  const browse = useBrowseController(props.jobs);
  return <JobsList browse={browse} {...props} {...controller} />;
}
