'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, Card, CheckIcon, DataTable, PageHeader, Kpi, type DataTableColumn } from '@credalent/ui';
import type { ReactNode } from 'react';
import { featureTiles, type Feature } from '../domain/featureMaster.ts';
import { featureCell, type FeatureCell, type Plan } from '../domain/plans.ts';

type FeatureMasterRow = Feature & { edit: ReactNode };

const SHOWN_ROUTES = 2;
const STEPS = ['master', 'plans', 'subscriptions', 'entitlements', 'app'] as const;

type Translate = ReturnType<typeof useTranslations<'ops.features'>>;

// The artboard's three marks (`.fc`): included is ink filled, an add-on is ink outlined, not in plan is a muted dash.
const MARKS = {
  included: { look: 'bg-text text-surface', mark: <CheckIcon className="size-4" /> },
  addon: { look: 'border-2 border-text text-text', mark: '+' },
  not_included: { look: 'text-text-3', mark: '–' },
} as const;

function Mark({ kind, label }: { kind: keyof typeof MARKS; label: string }) {
  return (
    <span title={label} className={`inline-grid size-6.5 place-items-center rounded-tag font-bold ${MARKS[kind].look}`}>
      <span aria-hidden="true">{MARKS[kind].mark}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

function PlanCell({ cell, t }: { cell: FeatureCell; t: Translate }) {
  if (cell.kind === 'number')
    return <span className="font-bold tabular-nums">{t('number', { value: cell.value })}</span>;
  // Never set on this plan (saved before the feature joined the master): words, so it cannot read as "Not in plan".
  if (cell.kind === 'not_set') return <span className="text-meta text-text-2">{t('legend.notSet')}</span>;
  // Unlimited Members read "Any" and Live jobs "Unlimited" (AIV-P5-076): words, in the place a number would be.
  if (cell.kind === 'any' || cell.kind === 'unlimited')
    return <span className="font-bold">{t(`legend.${cell.kind}`)}</span>;
  return <Mark kind={cell.kind} label={t(`legend.${cell.kind}`)} />;
}

// The arrow between two steps: an ink line and head, from the artboard's `.fb:after` and `:before` (wide screens only).
const ARROW =
  'xl:after:absolute xl:after:-end-6 xl:after:top-1/2 xl:after:h-0.5 xl:after:w-5 xl:after:bg-text xl:after:content-[""] ' +
  'xl:before:absolute xl:before:-end-[26px] xl:before:top-[calc(50%-5px)] xl:before:border-6 xl:before:border-transparent ' +
  'xl:before:border-s-text xl:before:content-[""]';

const groupHeading = (t: Translate) => (row: FeatureMasterRow) => (
  <span className="font-bold uppercase tracking-wide text-text-2">{t(`groups.${row.group}`)}</span>
);

// shortcut: plan names are not unique, so two drafts with one name read alike, add the price or saved date when an operator meets one.
const planName = (t: Translate, plan: Plan) =>
  plan.status === 'draft' ? t('columns.draftPlan', { name: plan.name }) : plan.name;

const featureColumns = (
  t: Translate,
  plans: Plan[],
  workspacesPerFeature: Record<string, number>,
): DataTableColumn<FeatureMasterRow>[] => [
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
  ...plans.map((plan) => ({
    id: plan.id,
    header: planName(t, plan),
    nowrap: true,
    cell: (row: FeatureMasterRow) => (
      <span className="block text-center">
        <PlanCell cell={featureCell(plan, row)} t={t} />
      </span>
    ),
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
  {
    id: 'workspaces',
    header: t('columns.workspaces'),
    basis: { kind: 'observed', label: t('basis') },
    numeric: true,
    nowrap: true,
    cell: (row) => t('number', { value: workspacesPerFeature[row.key] ?? 0 }),
  },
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
 * - The plan columns are the stored workspace plans, however many, in the order saved; the artboard's four names are
 *   its sample. A draft is marked "(draft)", and a plan saved before a feature joined the master reads "Not set".
 * - Unlimited values are drawn as "Any" (Members) and "Unlimited" (Live jobs). Agreed values are per workspace, so they
 *   are not a plan column.
 * - The Workspaces count is the workspaces with a running subscription that gives the feature: its plan, an add-on it
 *   bought or a live agreed override (AIV-P5-044). Workspaces with no subscription are not counted.
 * - The breadcrumb's "Billing and plans" is text, not a link: there is no /ops/billing page yet (AIV-P5-047 onward).
 * - No "See the impact" button in the Actions column: the AFeature artboard (/ops/billing/features/[key]) is AIV-P5-044
 *   (#1358), which builds it and adds the button.
 * - The Edit icon button is the shared 40 px target (AGENTS.md 4), not the artboard's 34 px.
 * - The four tiles are the shared Kpi (label above the figure, with its value-basis marker: AGENTS.md 1.7), not
 *   the artboard's large figure with the label below it.
 * - "Features by plan" is a heading above the table's card, and the footer copy sits at the foot of the DataTable
 *   without the artboard's divider line: the shared DataTable is itself the card and has one footer slot.
 * - Column headers and the Workspaces figures are start-aligned, as every shared DataTable column is: the plan cells are
 *   centred as on the artboard but their headers are not, and Workspaces and "Actions" are not right-aligned.
 * - The legend's marks are named for screen readers; the artboard names them only in `title`.
 * - The "Intake" group and its three rows (AIV-P2-176) are on no artboard; they are drawn like the other groups.
 * - No Credalent assistant panel (AIV-P5-064) and no console sidebar group (AIV-P5-053).
 * The artboard's "+1" after two route pills is kept: a third route or more shows as "+N", and the routes are named for
 * screen readers.
 */
export function FeatureMaster({
  rows,
  add,
  plans,
  workspacesPerFeature,
}: {
  rows: FeatureMasterRow[];
  add: ReactNode;
  /** The workspace plans, in the order they were saved. */
  plans: Plan[];
  /** By feature key; a feature no workspace has is absent. */
  workspacesPerFeature: Record<string, number>;
}) {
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
          <Kpi
            label={t('tiles.plans', { count: plans.length })}
            value={String(plans.length)}
            detail={plans.length ? plans.map((plan) => planName(t, plan)).join(', ') : t('tiles.noPlans')}
            {...basis}
          />
          <Kpi
            label={t('tiles.addOns')}
            value={String(tiles.addOns)}
            detail={tiles.addOnLabels.join(', ')}
            {...basis}
          />
          <Kpi label={t('tiles.routes')} value={String(tiles.routes)} detail={t('tiles.routesDetail')} {...basis} />
        </div>
        <section aria-labelledby="features-table" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="features-table" className="font-display text-section text-text">
              {t('caption')}
            </h2>
            <ul className="flex flex-wrap items-center gap-4 text-meta text-text-2">
              {(['included', 'addon', 'not_included'] as const).map((kind) => (
                <li key={kind} className="flex items-center gap-1.5">
                  <span aria-hidden="true">
                    <Mark kind={kind} label="" />
                  </span>
                  {t(`legend.${kind}`)}
                </li>
              ))}
              <li>{t('legend.numbers')}</li>
            </ul>
          </div>
          <DataTable
            caption={t('caption')}
            columns={featureColumns(t, plans, workspacesPerFeature)}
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
