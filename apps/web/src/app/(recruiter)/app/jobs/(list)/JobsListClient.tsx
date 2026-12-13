'use client';

import { JobsList, JobsTabs } from '@/features/jobs-list/components/JobsList.tsx';
import type { ClientOption, JobRow } from '@/features/jobs-list/domain/jobsList.ts';
import { useJobsListController } from '@/features/jobs-list/hooks/useJobsListController.ts';
import { JobsHeader } from './JobsHeader.tsx';

type Props = {
  header: { title: string; intro: string; add: string | null };
  rows: JobRow[];
  clients: ClientOption[] | null;
  canImport: boolean;
};

export function JobsListClient({ header, rows, clients, canImport }: Props) {
  const view = useJobsListController(rows, clients);
  return (
    <JobsList view={view} canImport={canImport} header={<JobsHeader {...header} tabs={<JobsTabs view={view} />} />} />
  );
}
