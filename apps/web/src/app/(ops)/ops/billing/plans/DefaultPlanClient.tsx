'use client';

import { DefaultPlan } from '@/features/ops/components/DefaultPlan.tsx';
import { useDefaultPlanController } from '@/features/ops/hooks/useDefaultPlanController.ts';

export function DefaultPlanClient({
  onDone,
  ...plan
}: {
  planId: string;
  name: string;
  isDefault: boolean;
  current: string | null;
  onDone: (name: string, isDefault: boolean) => void;
}) {
  return <DefaultPlan {...useDefaultPlanController(plan, onDone)} />;
}
