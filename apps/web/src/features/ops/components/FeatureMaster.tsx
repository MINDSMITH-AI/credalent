'use client';

import { useTranslations } from '@credalent/i18n/react';
import { DataTable, PageHeader, StatTile, type DataTableColumn } from '@credalent/ui';
import type { ReactNode } from 'react';
import { featureTiles, type Feature } from '../domain/featureMaster.ts';

export type FeatureMasterRow = Feature & { edit: ReactNode };

const PLAN_COLUMNS = ['trial', 'team', 'business', 'enterprise'] as const;
const STEPS = ['master', 'plans', 'subscriptions', 'entitlements', 'app'] as const;

type Translate = ReturnType<typeof useTranslations<'ops.features'>>;

const DASH = '–';
const notYet = (t: Translate) => (
  <>
    <span aria-hidden="true">{DASH}</span>
    <span className="sr-only">{t('notAvailable')}</span>
  </>
);
const featureColumns = (t: Translate): DataTableColumn<FeatureMasterRow>[] => [
  {
    id: 'feature',
    header: t('columns.feature'),
    cell: (row) => (
      <span className="flex flex-col">
        <span className="font-semibold text-text">{row.label}</span>
        <span className="font-mono text-meta text-text-2">{row.key}</span>
      </span>
    ),
  },
  { id: 'type', header: t('columns.type'), cell: (row) => t(`types.${row.type}`) },
  ...PLAN_COLUMNS.map((plan) => ({ id: plan, header: t(`columns.${plan}`), cell: () => notYet(t) })),
  {
    id: 'routes',
    header: t('columns.routes'),
    cell: (row) => (
      <ul className="flex flex-col gap-0.5 font-mono text-meta text-text-2">
        {row.routes.map((route) => (
          <li key={route}>{route}</li>
        ))}
      </ul>
    ),
  },
  { id: 'workspaces', header: t('columns.workspaces'), numeric: true, cell: () => notYet(t) },
  { id: 'actions', header: t('columns.actions'), cell: (row) => row.edit },
];

/**
 * The feature master at /ops/billing/features (AIV-P5-039), from artboard 5.1 (AFeatures). Deviations: no "plans use
 * them" figure, and no plan or Workspaces figures, because plans and subscriptions are not stored yet (AIV-P5-040,
 * AIV-P5-041): those cells say "Not yet available" instead of a dash that would claim "not in plan"; no Included /
 * Add-on / Not-in-plan legend for the same reason; no Credalent assistant panel (AIV-P5-064) or sidebar (AIV-P5-053).
 */
export function FeatureMaster({ rows, add }: { rows: FeatureMasterRow[]; add: ReactNode }) {
  const t = useTranslations('ops.features');
  const tiles = featureTiles(rows);
  const basis = { basis: 'observed', basisLabel: t('basis'), notAvailableLabel: t('notAvailable') } as const;
  return (
    <>
      <PageHeader title={t('title')} description={t('description')} actions={add} />
      <div className="flex flex-col gap-6">
        <section aria-labelledby="features-flow" className="flex flex-col gap-3">
          <h2 id="features-flow" className="text-card text-text">
            {t('flow.title')}
          </h2>
          <ol className="grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-5">
            {STEPS.map((step, index) => (
              <li key={step} className="flex gap-3 rounded-card border border-border bg-surface p-3 shadow-1">
                <span aria-hidden="true" className="font-display text-card text-text-2">
                  {index + 1}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-body font-semibold text-text">{t(`flow.${step}.name`)}</span>
                  <span className="text-meta text-text-2">
                    {step === 'master' ? t('flow.master.detail', { count: tiles.features }) : t(`flow.${step}.detail`)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </section>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label={t('tiles.features')}
            value={String(tiles.features)}
            detail={t('tiles.groups', { count: tiles.groups })}
            {...basis}
          />
          <StatTile label={t('tiles.plans')} value={null} detail={t('tiles.plansDetail')} {...basis} />
          <StatTile
            label={t('tiles.addOns')}
            value={String(tiles.addOns)}
            detail={tiles.addOnLabels.join(', ')}
            {...basis}
          />
          <StatTile
            label={t('tiles.routes')}
            value={String(tiles.routes)}
            detail={t('tiles.routesDetail')}
            {...basis}
          />
        </div>
        <section aria-labelledby="features-table" className="flex flex-col gap-3">
          <h2 id="features-table" className="text-card text-text">
            {t('caption')}
          </h2>
          <p className="text-meta text-text-2">{t('legend.plansPending')}</p>
          <DataTable
            caption={t('caption')}
            columns={featureColumns(t)}
            rows={rows}
            getRowId={(row) => row.key}
            group={{ key: (row) => row.group, heading: (row) => t(`groups.${row.group}`) }}
            emptyMessage={t('empty')}
          />
        </section>
        <p className="text-meta text-text-2">{t('footer')}</p>
      </div>
    </>
  );
}
