'use client';

import { PlansList } from '@/features/ops/components/PlansList.tsx';
import type { Feature, Plan } from '@/features/ops/domain/plans.ts';
import { usePlansController } from '@/features/ops/hooks/usePlansController.ts';
import type { ReactNode } from 'react';
import { PutOnSaleClient } from './PutOnSaleClient.tsx';

/** The plans as plain data from the server page; the row actions are built here so they can report back to the list. */
export function PlansClient({ plans, features, create }: { plans: Plan[]; features: Feature[]; create: ReactNode }) {
  const controller = usePlansController();
  return (
    <PlansList
      {...controller}
      create={create}
      features={features}
      rows={plans.map((plan) => ({
        ...plan,
        action:
          plan.status === 'draft' ? (
            <PutOnSaleClient planId={plan.id} name={plan.name} onDone={controller.onDone} />
          ) : null,
      }))}
    />
  );
}
