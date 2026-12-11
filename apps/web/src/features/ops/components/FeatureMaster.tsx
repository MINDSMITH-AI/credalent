'use client';

import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, DataTable, PageHeader, StatTile, type DataTableColumn } from '@credalent/ui';
import { Activity } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { featureTiles, type Feature } from '../domain/featureMaster.ts';

export type FeatureMasterRow = Feature & { edit: ReactNode };

const PLAN_COLUMNS = ['trial', 'team', 'business', 'enterprise'] as const;
const STEPS = ['master', 'plans', 'subscriptions', 'entitlements', 'app'] as const;

type Translate = ReturnType<typeof useTranslations<'ops.features'>>;

const DASH = '–';
const SEPARATOR = '/';
const notYet = (t: Translate) => (
  <>
    <span aria-hidden="true">{DASH}</span>
    <span className="sr-only">{t('notAvailable')}</span>
  </>
);

// The arrow between two steps: an ink line and head, from the artboard's `.fb:after` and `:before` (wide screens only).
const ARROW =
  'xl:after:absolute xl:after:-end-6 xl:after:top-1/2 xl:after:h-0.5 xl:after:w-5 xl:after:bg-text xl:after:content-[""] ' +
  'xl:before:absolute xl:before:-end-[26px] xl:before:top-[calc(50%-5px)] xl:before:border-[6px] xl:before:border-transparent ' +
  'xl:before:border-s-text xl:before:content-[""] rtl:xl:before:rotate-180';

const groupHeading = (t: Translate) => (row: FeatureMasterRow) => (
  <span className="font-bold uppercase tracking-[.04em]">{t(`groups.${row.group}`)}</span>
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
  {
    id: 'type',
    header: t('columns.type'),
    cell: (row) => <span className="text-meta text-text-2">{t(`types.${row.type}`)}</span>,
  },
  ...PLAN_COLUMNS.map((plan) => ({ id: plan, header: t(`columns.${plan}`), cell: () => notYet(t) })),
  {
    id: 'routes',
    header: t('columns.routes'),
    cell: (row) => (
      <ul className="flex flex-wrap gap-1.5">
        {row.routes.map((route) => (
          <li
            key={route}
            className="whitespace-nowrap rounded-md bg-surface-subtle px-1.5 py-0.5 font-mono text-[12px] text-text"
          >
            {route}
          </li>
        ))}
      </ul>
    ),
  },
  { id: 'workspaces', header: t('columns.workspaces'), numeric: true, cell: () => notYet(t) },
  {
    id: 'actions',
    header: t('columns.actions'),
    cell: (row) => (
      <span className="flex justify-end gap-1.5">
        {/* The impact page does not exist yet (AIV-P5-044, #1358): until it does, this link answers the not-found page. */}
        <Link
          href={`/ops/billing/features/${encodeURIComponent(row.key)}` as Route}
          className={buttonClassName('secondary', 'iconOnly')}
          aria-label={t('edit.impactLabel', { label: row.label })}
          title={t('edit.impact')}
        >
          <Activity aria-hidden="true" className="size-4" />
        </Link>
        {row.edit}
      </span>
    ),
  },
];

/**
 * The feature master at /ops/billing/features (AIV-P5-039), from artboard 5.1 (AFeatures). Deviations from it, each
 * with its reason:
 * - Plan columns, "plans use them" and the Workspaces column show "Not yet available" in place of figures, and the
 *   Included / Add-on / Not-in-plan legend is left out: plans and subscriptions are not stored yet (AIV-P5-040,
 *   AIV-P5-041, AIV-P5-042); a dash alone would claim "not in plan".
 * - The breadcrumb's "Billing and plans" is text, not a link: there is no /ops/billing page yet (AIV-P5-047 onward).
 * - "See the impact" links to /ops/billing/features/[key], which does not exist until AIV-P5-044 (#1358): it answers the
 *   not-found page until then.
 * - The icon buttons are the shared 40 px target (AGENTS.md 4), not the artboard's 34 px; "Edit" draws a pen where the
 *   artboard draws a page, because the shared icon set has no matching page-and-lines icon.
 * - No Credalent assistant panel (AIV-P5-064) and no console sidebar group (AIV-P5-053, AIV-P5-068).
 * - The four tiles are the shared StatTile (label above the figure, with its value-basis marker: AGENTS.md 1.7), not the
 *   artboard's large figure with the label below it, and sit in one row of four on wide screens.
 * - Group headings are the DataTable's row-group headers, uppercase as the artboard's `.grp` row.
 */
export function FeatureMaster({ rows, add }: { rows: FeatureMasterRow[]; add: ReactNode }) {
  const t = useTranslations('ops.features');
  const tiles = featureTiles(rows);
  const basis = { basis: 'observed', basisLabel: t('basis'), notAvailableLabel: t('notAvailable') } as const;
  return (
    <>
      <PageHeader
        breadcrumb={
          <nav aria-label={t('breadcrumb.label')} className="flex flex-wrap gap-1.5 text-meta text-text-2">
            <span>{t('breadcrumb.billing')}</span>
            <span aria-hidden="true">{SEPARATOR}</span>
            <span aria-current="page">{t('title')}</span>
          </nav>
        }
        title={t('title')}
        description={t('description')}
        actions={add}
      />
      <div className="flex flex-col gap-4">
        <section
          aria-labelledby="features-flow"
          className="flex flex-col gap-3 rounded-card border border-border bg-surface p-5 shadow-1"
        >
          <h2 id="features-flow" className="text-card text-text">
            {t('flow.title')}
          </h2>
          <ol className="grid list-none gap-3 p-0 xl:grid-cols-5 xl:gap-0">
            {STEPS.map((step, index) => (
              <li
                key={step}
                className={`relative flex flex-col gap-1 rounded-[14px] border p-4 xl:me-7 ${
                  index === 0 ? 'border-text bg-text text-on-action' : 'border-border-strong bg-surface text-text'
                } ${index < STEPS.length - 1 ? ARROW : ''}`}
              >
                <span aria-hidden="true" className="font-mono text-[11px] opacity-70">
                  {index + 1}
                </span>
                <b>{t(`flow.${step}.name`)}</b>
                <span className="text-meta opacity-80">
                  {step === 'master' ? t('flow.master.detail', { count: tiles.features }) : t(`flow.${step}.detail`)}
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
        <section
          aria-labelledby="features-table"
          className="overflow-hidden rounded-card border border-border bg-surface shadow-1"
        >
          <h2 id="features-table" className="px-[18px] py-4 text-card text-text">
            {t('caption')}
          </h2>
          <DataTable
            caption={t('caption')}
            columns={featureColumns(t)}
            rows={rows}
            getRowId={(row) => row.key}
            group={{ key: (row) => row.group, heading: groupHeading(t) }}
            emptyMessage={t('empty')}
          />
          <p className="max-w-none border-t border-border px-[18px] py-3 text-meta text-text-2">{t('footer')}</p>
        </section>
      </div>
    </>
  );
}
