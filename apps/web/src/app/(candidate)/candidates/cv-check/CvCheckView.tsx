'use client';

import { CvCheck } from '@/features/candidate-cv-check/components/CvCheck.tsx';
import type { JobOption } from '@/features/candidate-cv-check/domain/cvCheck.ts';
import { useCvCheckController } from '@/features/candidate-cv-check/hooks/useCvCheckController.ts';

export function CvCheckView({ jobs, job }: { jobs: JobOption[]; job: string | null }) {
  return <CvCheck {...useCvCheckController(jobs, job)} />;
}
