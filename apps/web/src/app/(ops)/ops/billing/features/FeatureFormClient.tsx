'use client';

import { FeatureForm } from '@/features/ops/components/FeatureForm.tsx';
import type { Feature } from '@/features/ops/domain/featureMaster.ts';
import { useFeatureFormController } from '@/features/ops/hooks/useFeatureFormController.ts';

export function FeatureFormClient({ feature }: { feature?: Feature }) {
  return <FeatureForm {...useFeatureFormController(feature)} />;
}
