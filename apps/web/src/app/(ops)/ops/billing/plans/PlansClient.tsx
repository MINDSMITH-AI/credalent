'use client';

import { useTranslations } from '@credalent/i18n/react';
import { RowActions } from '@credalent/ui';
import { Pencil } from 'lucide-react';
import Link from 'next/link';
import { DeletedList } from '@/features/ops/components/DeletedList.tsx';
import { DeletePlan } from '@/features/ops/components/DeletePlan.tsx';
import { PlansList } from '@/features/ops/components/PlansList.tsx';
import { RestoreDeleted } from '@/features/ops/components/RestoreDeleted.tsx';
import type { Feature, Plan } from '@/features/ops/domain/plans.ts';
import { usePlansController } from '@/features/ops/hooks/usePlansController.ts';
import { useDeletePlanController, useRestorePlanController } from '@/features/ops/hooks/useRemovalControllers.ts';
import type { DeletedPlanRow } from '@/server/operator';
import type { ReactNode } from 'react';
import { DefaultPlanClient } from './DefaultPlanClient.tsx';
import { PutOnSaleClient } from './PutOnSaleClient.tsx';

/** The plans as plain data from the server page; the row actions are built here so they can report back to the list. */
function DeletePlanFlow(props: Parameters<typeof useDeletePlanController>[0]) {
  return <DeletePlan {...useDeletePlanController(props)} />;
}

function RestorePlanFlow({ id, name, onDone }: { id: string; name: string; onDone: (name: string) => void }) {
  const t = useTranslations('ops.plans.remove');
  const e = useTranslations('ops.plans.form.errors');
  const view = useRestorePlanController(id, () => onDone(name));
  return (
    <RestoreDeleted
      name={name}
      body={t('restoreBody')}
      failed={view.failure ? e(view.failure as 'not_found') : null}
      view={view}
    />
  );
}

export function PlansClient({
  plans,
  deleted,
  features,
  create,
}: {
  plans: Plan[];
  deleted: DeletedPlanRow[];
  features: Feature[];
  create: ReactNode;
}) {
  const controller = usePlansController();
  const t = useTranslations('ops.plans.edit');
  // The list takes what it draws; the two callbacks below go to the row actions.
  const { onDone, onDefaultChanged, onDeleted, onRestored, ...list } = controller;
  const td = useTranslations('ops.plans');
  return (
    <PlansList
      {...list}
      create={create}
      features={features}
      deleted={{
        count: deleted.length,
        list: (
          <DeletedList
            caption={td('remove.caption')}
            whatHeader={td('remove.audience')}
            rows={deleted.map(({ audience, ...row }) => ({ ...row, what: td(`tabs.${audience}`) }))}
            renderRestore={(row) => <RestorePlanFlow id={row.id} name={row.name} onDone={onRestored} />}
          />
        ),
      }}
      rows={plans.map((plan) => ({
        ...plan,
        action: (
          <div className="flex items-center justify-end gap-1">
            {plan.status === 'draft' ? (
              <>
                {!plan.everOnSale && (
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
                )}
                <PutOnSaleClient planId={plan.id} name={plan.name} onDone={onDone} />
              </>
            ) : plan.audience === 'workspace' ? (
              <DefaultPlanClient
                planId={plan.id}
                name={plan.name}
                isDefault={plan.isDefault}
                current={plans.find((other) => other.isDefault)?.name ?? null}
                onDone={onDefaultChanged}
              />
            ) : null}
            <DeletePlanFlow planId={plan.id} name={plan.name} onDone={() => onDeleted(plan.name)} />
          </div>
        ),
      }))}
    />
  );
}
