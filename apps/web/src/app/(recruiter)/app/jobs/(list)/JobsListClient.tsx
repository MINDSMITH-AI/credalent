'use client';

import { JobsList } from '@/features/jobs-list/components/JobsList.tsx';
import type { JobRow } from '@/features/jobs-list/domain/jobsList.ts';
import { useJobsListController } from '@/features/jobs-list/hooks/useJobsListController.ts';
import { JobsBar, JobsHeader } from './JobsHeader.tsx';

type Props = {
  header: { title: string; intro: string; add: string | null; addLocked?: string | null };
  rows: JobRow[];
  canImport: boolean;
};

export function JobsListClient({ header, rows, canImport }: Props) {
  const view = useJobsListController(rows);
  return (
    <>
      <JobsList view={view} canImport={canImport} header={<JobsHeader title={header.title} intro={header.intro} />} />
      <JobsBar add={header.add} addLocked={header.addLocked ?? null} />
    </>
  );
}
