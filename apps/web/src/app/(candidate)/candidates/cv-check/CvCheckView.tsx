'use client';

import { CvCheck } from '@/features/candidate-cv-check/components/CvCheck.tsx';
import { useCvCheckController } from '@/features/candidate-cv-check/hooks/useCvCheckController.ts';

export function CvCheckView() {
  return <CvCheck {...useCvCheckController()} />;
}
