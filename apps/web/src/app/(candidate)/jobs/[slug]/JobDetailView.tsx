'use client';

import { JobDetail, type JobDetailProps } from '@/features/public-jobs/components/JobDetail.tsx';
import { usePreparationController } from '@/features/public-jobs/hooks/usePreparationController.ts';

export function JobDetailView(props: JobDetailProps) {
  const preparation = usePreparationController(props.competencies);
  return <JobDetail {...props} preparation={preparation} />;
}
