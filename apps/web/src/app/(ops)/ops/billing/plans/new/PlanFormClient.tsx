'use client';

import { PlanForm } from '@/features/ops/components/PlanForm.tsx';
import type { Feature, Plan } from '@/features/ops/domain/plans.ts';
import { usePlanFormController } from '@/features/ops/hooks/usePlanFormController.ts';

/** The feature master as plain data from the server page: the form sets a value for each feature. */
export function PlanFormClient({ features, draft }: { features: Feature[]; draft?: Plan }) {
  return <PlanForm {...usePlanFormController(features, draft)} />;
}
