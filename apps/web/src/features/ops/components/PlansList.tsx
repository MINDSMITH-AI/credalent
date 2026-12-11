'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  DataTable,
  FilterTabs,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
  type StatusBadgeStatus,
} from '@credalent/ui';
import { displayStatus } from '@credalent/billing';
import type { ReactNode } from 'react';
import { formatAed, type Plan, type PlanAudience, type PlanFields } from '../domain/plans.ts';

export type PlanRow = Plan & { action: ReactNode };
export type Translate = ReturnType<typeof useTranslations<'ops.plans'>>;

const DASH = '–';
const SEPARATOR = '/';
const BADGE: Record<ReturnType<typeof displayStatus>, StatusBadgeStatus> = {
  on_sale: 'supported',
  draft: 'needsValidation',
  private: 'informational',
};

/** A plan's price as it is charged: "AED 1,450 a month, or AED 14,500 a year". */
export const priceLine = (t: Translate, plan: PlanFields) => {
  const amount = formatAed(plan.price);
  return plan.period === 'monthly_and_yearly'
    ? t('price.both', { monthly: amount, yearly: plan.yearlyPrice ? formatAed(plan.yearlyPrice) : amount })
    : t(`price.${plan.period}`, { amount });
};

// The price with the VAT basis beneath it.
const priceOf = (t: Translate, plan: Plan) => {
  const line = priceLine(t, plan);
  return (
    <span className="flex flex-col">
      <span className="font-semibold text-text">{line}</span>
      <span className="text-meta text-text-2">{t(`vat.${plan.vat}`)}</span>
    </span>
  );
};

/** What a plan includes, from its limits: "3 members · 5 live jobs · 14-day free trial". */
export const includesOf = (t: Translate, plan: PlanFields) =>
  plan.audience === 'workspace'
    ? [
        t('includes.members', { count: plan.membersIncluded ?? 0 }),
        t('includes.liveJobs', { count: plan.liveJobs ?? 0 }),
        ...(plan.trialDays ? [t('includes.trial', { days: plan.trialDays })] : []),
      ].join(' · ')
    : [
        plan.eligibility && t(`eligibility.${plan.eligibility}`),
        plan.endsAfterMonths && t('includes.endsAfter', { months: plan.endsAfterMonths }),
      ]
        .filter(Boolean)
        .join(' · ');

const columns = (t: Translate): DataTableColumn<PlanRow>[] => [
  {
    id: 'plan',
    header: t('columns.plan'),
    cell: (row) => (
      <span className="flex flex-col">
        <span className="font-semibold text-text">{row.name}</span>
        <span className="text-meta text-text-2">{row.description}</span>
      </span>
    ),
  },
  { id: 'price', header: t('columns.price'), cell: (row) => priceOf(t, row) },
  { id: 'includes', header: t('columns.includes'), cell: (row) => includesOf(t, row) },
  {
    id: 'subscribers',
    header: t('columns.subscribers'),
    numeric: true,
    cell: () => (
      <>
        <span aria-hidden="true">{DASH}</span>
        <span className="sr-only">{t('notAvailable')}</span>
      </>
    ),
  },
  {
    id: 'status',
    header: t('columns.status'),
    cell: (row) => <StatusBadge status={BADGE[displayStatus(row)]} label={t(`status.${displayStatus(row)}`)} />,
  },
  {
    id: 'actions',
    header: t('columns.actions'),
    cell: (row) => <span className="flex justify-end">{row.action}</span>,
  },
];

/**
 * Plans and pricing at /ops/billing/plans (AIV-P5-027), from artboard 2.4 (APlans). Deviations from it, each with its reason:
 * - The "What each workspace plan includes" and "What each candidate plan includes" comparison tables are not drawn,
 *   and "Includes" lists a plan's limits only: they read the feature master and come with AIV-P5-040 (#1354).
 * - Subscribers show "Not yet available" (AGENTS.md 1.7): no subscription is stored until AIV-P5-028 (#532).
 * - The Edit column holds "Put on sale" for a draft and nothing for a plan already on sale: a plan's content is not
 *   editable here (a price change with notice is AIV-P5-072, #1388), and the ticket's Gherkin has no edit scenario.
 * - The note "Prices on this screen are examples for the prototype" is left out: nothing is seeded, so every price is
 *   one an operator saved.
 * - The workspace tab's "Prices exclude VAT" is left out: VAT is chosen per plan, so each price says its own basis.
 * - A plan's status chip is the shared StatusBadge (check, warning and info icons with the word), not the artboard's
 *   own chips; a private plan reads "Private" whether or not it is on sale, as the artboard lists Enterprise.
 * - The breadcrumb's "Billing" is text, not a link: there is no /ops/billing page yet (AIV-P5-047 onward).
 * - No Credalent assistant panel (AIV-P5-064) and no console sidebar group (AIV-P5-053).
 */
export function PlansList({
  rows,
  audience,
  onAudienceChange,
  create,
}: {
  rows: PlanRow[];
  audience: PlanAudience;
  onAudienceChange: (value: string) => void;
  create: ReactNode;
}) {
  const t = useTranslations('ops.plans');
  const shown = rows.filter((row) => row.audience === audience);
  const count = (a: PlanAudience) => rows.filter((row) => row.audience === a).length;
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
        actions={create}
      />
      <div className="flex flex-col gap-4">
        <FilterTabs
          label={t('tabs.label')}
          value={audience}
          onValueChange={onAudienceChange}
          tabs={[
            { value: 'workspace', label: t('tabs.workspace'), count: count('workspace') },
            { value: 'candidate', label: t('tabs.candidate'), count: count('candidate') },
          ]}
        />
        <section aria-labelledby="plans-table" className="flex flex-col gap-3">
          <h2 id="plans-table" className="text-card text-text">
            {t(`sections.${audience}.title`)}
          </h2>
          <p className="text-body text-text-2">{t(`sections.${audience}.note`)}</p>
          <DataTable
            caption={t(`sections.${audience}.title`)}
            columns={columns(t)}
            rows={shown}
            getRowId={(row) => row.id}
            emptyMessage={t('empty')}
          />
        </section>
      </div>
    </>
  );
}
