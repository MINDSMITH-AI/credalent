'use client';

import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import { DataTable, type DataTableColumn } from '@credalent/ui';
import { featureCell, type Feature, type Plan } from '../domain/plans.ts';

type Translate = ReturnType<typeof useTranslations<'ops.plans'>>;

const columnsOf = (t: Translate, plans: Plan[]): DataTableColumn<Feature>[] => [
  { id: 'feature', header: t('matrix.feature'), cell: (feature) => <span className="text-text">{feature.label}</span> },
  ...plans.map((plan) => ({
    id: plan.id,
    header: plan.name,
    cell: (feature: Feature) => {
      const cell = featureCell(plan, feature);
      if (cell.kind !== 'number') return t(`matrix.${cell.kind}`);
      const value = t('matrix.number', { value: cell.value });
      // Evidence checks say what happens above the quota (AIV-P5-081): the plan's price, or that new checks wait.
      if (cell.overage === undefined) return value;
      const above = cell.overage
        ? t('matrix.overage', { price: formatMoney(cell.overage, defaultLocale) })
        : t('matrix.waits');
      return `${value} · ${above}`;
    },
  })),
];

/**
 * "What each workspace plan includes" (AIV-P5-040): one row per feature of the master, one column per workspace plan,
 * read from what each plan stored: a number, Included, Not included or Add-on. A feature the plan never set (a plan saved
 * before the feature joined the master) reads "Not set", never "Not included".
 */
export function PlanMatrix({ plans, features }: { plans: Plan[]; features: Feature[] }) {
  const t = useTranslations('ops.plans');
  const tc = useTranslations('tableCards');
  if (plans.length === 0 || features.length === 0) return null;
  return (
    // Not a named landmark: when the table scrolls, DataTable names its scroll box after the caption, the same text as this
    // heading, and two landmarks with one name fail axe (landmark-unique).
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-section text-text">{t('matrix.title')}</h2>
      <p className="text-body text-text-2">{t('matrix.note')}</p>
      <DataTable
        caption={t('matrix.title')}
        columns={columnsOf(t, plans)}
        stackBelow={{
          title: 'feature',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={features}
        getRowId={(feature) => feature.key}
        emptyMessage={t('empty')}
      />
    </section>
  );
}
