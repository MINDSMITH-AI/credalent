'use client';

import { Subscription } from '@/features/candidate-plus/components/Subscription.tsx';
import type { MyPlan } from '@/features/candidate-plus/domain/plan.ts';
import { useManagePlusController } from '@/features/candidate-plus/hooks/useManagePlusController.ts';

export function SubscriptionView(props: { plan: MyPlan; price: string }) {
  return <Subscription {...props} model={useManagePlusController()} />;
}
