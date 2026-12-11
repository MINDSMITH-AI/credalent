'use client';

import { PlanForm } from '@/features/ops/components/PlanForm.tsx';
import { usePlanFormController } from '@/features/ops/hooks/usePlanFormController.ts';

export function PlanFormClient() {
  return <PlanForm {...usePlanFormController()} />;
}
