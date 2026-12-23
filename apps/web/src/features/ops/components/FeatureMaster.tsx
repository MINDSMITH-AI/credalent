'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, Card, DataTable, PageHeader, Kpi, type DataTableColumn } from '@credalent/ui';
import type { ReactNode } from 'react';
import { featureTiles, type Feature } from '../domain/featureMaster.ts';

type FeatureMasterRow = Feature & { edit: ReactNode };

const PLAN_COLUMNS = ['trial', 'team', 'business', 'enterprise'] as const;
const SHOWN_ROUTES = 2;
const STEPS = ['master', 'plans', 'subscriptions', 'entitlements', 'app'] as const;

type Translate = ReturnType<typeof useTranslations<'ops.features'>>;

const DASH = '–';
const notYet = (t: Translate) => (
  <>
    <span aria-hidden="true">{DASH}</span>
    <span className="sr-only">{t('notAvailable')}</span>
  </>
);

// The arrow between two steps: an ink line and head, from the artboard's `.fb:after` and `:before` (wide screens only).
const ARROW =
  'xl:after:absolute xl:after:-end-6 xl:after:top-1/2 xl:after:h-0.5 xl:after:w-5 xl:after:bg-text xl:after:content-[""] ' +
  'xl:before:absolute xl:before:-end-[26px] xl:before:top-[calc(50%-5px)] xl:before:border-6 xl:before:border-transparent ' +
  'xl:before:border-s-text xl:before:content-[""]';

const groupHeading = (t: Translate) => (row: FeatureMasterRow) => (
  <span className="font-bold uppercase tracking-wide text-text-2">{t(`groups.${row.group}`)}</span>
);

const featureColumns = (t: Translate): DataTableColumn<FeatureMasterRow>[] => [
  {
    id: 'feature',
    header: t('columns.feature'),
    cell: (row) => (
      <span className="flex flex-col">
        <span className="font-bold text-text">{row.label}</span>
        <span className="font-mono text-chip text-text-2">{row.key}</span>
      </span>
    ),
  },
  {
    id: 'type',
    header: t('columns.type'),
    nowrap: true,
    cell: (row) => <span className="text-meta text-text-2">{t(`types.${row.type}`)}</span>,
  },
  ...PLAN_COLUMNS.map((plan) => ({
    id: plan,
    header: t(`columns.${plan}`),
    nowrap: true,
    cell: () => <span className="block text-center">{notYet(t)}</span>,
  })),
  {
    id: 'routes',
    header: t('columns.routes'),
    cell: (row) => (
      <ul className="flex flex-wrap items-center gap-2">
        {row.routes.slice(0, SHOWN_ROUTES).map((route) => (
          <li
            key={route}
            className="whitespace-nowrap rounded-tag bg-surface-subtle px-1.5 py-0.5 font-mono text-chip text-text"
          >
            {route}
          </li>
        ))}
        {row.routes.length > SHOWN_ROUTES && (
          <li className="text-meta text-text-2">
            <span aria-hidden="true">{t('moreRoutes', { count: row.routes.length - SHOWN_ROUTES })}</span>
            <span className="sr-only">{row.routes.slice(SHOWN_ROUTES).join(', ')}</span>
          </li>
        )}
      </ul>
    ),
  },
  { id: 'workspaces', header: t('columns.workspaces'), numeric: true, nowrap: true, cell: () => notYet(t) },
  {
    id: 'actions',
    header: t('columns.actions'),
    actions: true,
    cell: (row) => <span className="flex justify-end gap-2">{row.edit}</span>,
  },
];

/**
 * The feature master at /ops/billing/features (AIV-P5-039), from artboard 5.1 (AFeatures). Deviations from it, each
 * with its reason:
 * - Plan columns, "plans use them" and the Workspaces column show "Not yet available" in place of figures, and the
 *   Included / Add-on / Not-in-plan legend is left out: plans and subscriptions are not stored yet (AIV-P5-040,
 *   AIV-P5-041, AIV-P5-042); a dash alone would claim "not in plan".
 * - The breadcrumb's "Billing and plans" is text, not a link: there is no /ops/billing page yet (AIV-P5-047 onward).
 * - No "See the impact" button in the Actions column: /ops/billing/features/[key] does not exist until AIV-P5-044
 *   (#1358), which adds it.
 * - The Edit icon button is the shared 40 px target (AGENTS.md 4), not the artboard's 34 px.
 * - The four tiles are the shared Kpi (label above the figure, with its value-basis marker: AGENTS.md 1.7), not
 *   the artboard's large figure with the label below it.
 * - "Features by plan" is a heading above the table's card, and the footer copy sits at the foot of the DataTable
 *   without the artboard's divider line: the shared DataTable is itself the card and has one footer slot.
 * - Column headers are left-aligned: the shared DataTable aligns only numeric columns, so the plan cells are centred
 *   as on the artboard but their headers, and "Actions", are not (the artboard centres the plans and right-aligns Actions).
 * - The "Intake" group and its three rows (AIV-P2-176) are on no artboard; they are drawn like the other groups.
 * - No Credalent assistant panel (AIV-P5-064) and no console sidebar group (AIV-P5-053).
 * The artboard's "+1" after two route pills is kept: a third route or more shows as "+N", and the routes are named for
 * screen readers.
 */
export function FeatureMaster({ rows, add }: { rows: FeatureMasterRow[]; add: ReactNode }) {
  const t = useTranslations('ops.features');
  const tc = useTranslations('tableCards');
  const tiles = featureTiles(rows);
  const basis = { basis: 'observed', basisLabel: t('basis'), notAvailableLabel: t('notAvailable') } as const;
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('breadcrumb.label')}
            items={[<span key="1">{t('breadcrumb.billing')}</span>, <span key="2">{t('title')}</span>]}
          />
        }
        title={t('title')}
        description={t('description')}
        actions={add}
      />
      <div className="flex flex-col gap-4">
        <Card as="section" aria-labelledby="features-flow" contentClassName="flex flex-col gap-3">
          <h2 id="features-flow" className="font-display text-section text-text">
            {t('flow.title')}
          </h2>
          <ol className="grid list-none gap-3 p-0 xl:grid-cols-5 xl:gap-0">
            {STEPS.map((step, index) => (
              <li key={step} className={`relative flex xl:me-7 ${index < STEPS.length - 1 ? ARROW : ''}`}>
                <Card tone={index === 0 ? 'panel' : 'inset'} className="flex-1" contentClassName="flex flex-col gap-1">
                  <span aria-hidden="true" className="font-mono text-caption opacity-70">
                    {index + 1}
                  </span>
                  <b>{t(`flow.${step}.name`)}</b>
                  <span className="text-meta opacity-80">
                    {step === 'master' ? t('flow.master.detail', { count: tiles.features }) : t(`flow.${step}.detail`)}
                  </span>
                </Card>
              </li>
            ))}
          </ol>
        </Card>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi
            label={t('tiles.features')}
            value={String(tiles.features)}
            detail={t('tiles.groups', { count: tiles.groups })}
            {...basis}
          />
          <Kpi label={t('tiles.plans')} value={null} detail={t('tiles.plansDetail')} {...basis} />
          <Kpi
            label={t('tiles.addOns')}
            value={String(tiles.addOns)}
            detail={tiles.addOnLabels.join(', ')}
            {...basis}
          />
          <Kpi label={t('tiles.routes')} value={String(tiles.routes)} detail={t('tiles.routesDetail')} {...basis} />
        </div>
        <section aria-labelledby="features-table" className="flex flex-col gap-3">
          <h2 id="features-table" className="font-display text-section text-text">
            {t('caption')}
          </h2>
          <DataTable
            caption={t('caption')}
            columns={featureColumns(t)}
            stackBelow={{
              title: 'feature',
              action: 'actions',
              sortLabel: tc('sortLabel'),
              ascendingLabel: tc('ascending'),
              descendingLabel: tc('descending'),
            }}
            rows={rows}
            getRowId={(row) => row.key}
            group={{ key: (row) => row.group, heading: groupHeading(t) }}
            emptyMessage={t('empty')}
            footer={t('footer')}
          />
        </section>
      </div>
    </>
  );
}
