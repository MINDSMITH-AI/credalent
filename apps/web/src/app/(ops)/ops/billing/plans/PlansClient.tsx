'use client';

import { useTranslations } from '@credalent/i18n/react';
import { RowActions } from '@credalent/ui';
import { Pencil } from 'lucide-react';
import Link from 'next/link';
import { PlansList } from '@/features/ops/components/PlansList.tsx';
import type { Feature, Plan } from '@/features/ops/domain/plans.ts';
import { usePlansController } from '@/features/ops/hooks/usePlansController.ts';
import type { ReactNode } from 'react';
import { DefaultPlanClient } from './DefaultPlanClient.tsx';
import { PutOnSaleClient } from './PutOnSaleClient.tsx';

/** The plans as plain data from the server page; the row actions are built here so they can report back to the list. */
export function PlansClient({ plans, features, create }: { plans: Plan[]; features: Feature[]; create: ReactNode }) {
  const controller = usePlansController();
  const t = useTranslations('ops.plans.edit');
  // The list takes what it draws; the two callbacks below go to the row actions.
  const { onDone, onDefaultChanged, ...list } = controller;
  return (
    <PlansList
      {...list}
      create={create}
      features={features}
      rows={plans.map((plan) => ({
        ...plan,
        action:
          plan.status === 'draft' ? (
            <div className="flex items-center gap-1">
              <RowActions
                actions={[
                  {
                    id: 'edit',
                    label: t('open'),
                    name: t('openLabel', { name: plan.name }),
                    icon: <Pencil aria-hidden="true" className="size-4" />,
                    link: <Link href={`/ops/billing/plans/${plan.id}/edit`} />,
                  },
                ]}
              />
              <PutOnSaleClient planId={plan.id} name={plan.name} onDone={onDone} />
            </div>
          ) : plan.audience === 'workspace' ? (
            <DefaultPlanClient
              planId={plan.id}
              name={plan.name}
              isDefault={plan.isDefault}
              current={plans.find((other) => other.isDefault)?.name ?? null}
              onDone={onDefaultChanged}
            />
          ) : null,
      }))}
    />
  );
}
