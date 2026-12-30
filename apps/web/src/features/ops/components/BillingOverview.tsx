'use client';

import { defaultLocale, formatMoney } from '@credalent/i18n';
import { emptyValue, useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  buttonClassName,
  Chip,
  DataTable,
  FilterTabs,
  Kpi,
  PageHeader,
  Pager,
  type DataTableColumn,
} from '@credalent/ui';
import { AlertTriangle, CalendarClock, CalendarX, Check } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type { BillingOverviewView, SubscriptionRow } from '../domain/billingOverview.ts';
import { aed, atNoon, INVOICES_PAGE } from '../domain/invoices.ts';
import { companyTabHref } from '../domain/workspaces.ts';
import { useInvoiceColumns } from './InvoicesList.tsx';

const PAGE = 10;
const icon = 'size-3.5';
const looks: Record<SubscriptionRow['status'], { tone: 'neutral' | 'warn' | 'ok'; icon: ReactNode }> = {
  active: { tone: 'ok', icon: <Check aria-hidden="true" className={icon} /> },
  overdue: { tone: 'warn', icon: <AlertTriangle aria-hidden="true" className={icon} /> },
  ending: { tone: 'neutral', icon: <CalendarX aria-hidden="true" className={icon} /> },
  upcoming: { tone: 'neutral', icon: <CalendarClock aria-hidden="true" className={icon} /> },
};

const whole = (amountMinor: number) => formatMoney({ amountMinor, currency: 'AED' }, defaultLocale);

const columns = (t: ReturnType<typeof useTranslations<'ops.billing'>>): DataTableColumn<SubscriptionRow>[] => [
  {
    id: 'customer',
    header: t('columns.customer'),
    cell: (row) => (
      <Link
        href={companyTabHref(row.workspaceId, 'subscription') as Route}
        className="font-bold text-text underline-offset-4 hover:underline"
      >
        {row.customer}
      </Link>
    ),
  },
  { id: 'plan', header: t('columns.plan'), nowrap: true, cell: (row) => row.planName },
  {
    id: 'members',
    header: t('columns.members'),
    numeric: true,
    nowrap: true,
    cell: (row) => t('members', { used: row.used, of: row.members }),
  },
  {
    id: 'price',
    header: t('columns.price'),
    numeric: true,
    nowrap: true,
    cell: (row) => (row.netMinor === null ? emptyValue : whole(row.netMinor)),
  },
  {
    id: 'period',
    header: t('columns.period'),
    nowrap: true,
    cell: (row) => t(`period.${row.period}`),
  },
  {
    id: 'renewal',
    header: t('columns.renewal'),
    nowrap: true,
    cell: (row) => (row.endsOn ? t('ends', { date: atNoon(row.endsOn) }) : t('renews', { date: atNoon(row.renewsOn) })),
  },
  {
    id: 'status',
    header: t('columns.status'),
    nowrap: true,
    cell: (row) => (
      <Chip tone={looks[row.status].tone} icon={looks[row.status].icon}>
        {t(`status.${row.status}`)}
      </Chip>
    ),
  },
];

/**
 * Billing at /ops/billing (AIV-P5-053), from artboard ABilling. Deviations, each with its reason (also in the PR body):
 * - The workspace side only: Plus subscribers, failed payments, candidate rows and the refund form are #298's and #1360's,
 *   so the tiles are the two of the workspaces and two of the invoices, and the table needs no audience filter.
 * - A workspace on a trial has no subscription yet, so it has no row: the "Paying workspaces" tile counts it.
 * - No line under a customer's name, and the latest invoices are the Invoices list's own columns (Period and Due, not
 *   Issued), so a row reads the same on both pages.
 * - The "Deleted" view of the subscriptions and its "Restore" (AIV-P2-240) are on no artboard.
 * - Two tables on one page, so the page scrolls as a whole; the title has no line under it (owner, 27 Dec 2026).
 */
export function BillingOverview({
  view,
  deleted,
}: {
  view: BillingOverviewView;
  /** The soft-deleted subscriptions (AIV-P2-240): how many, and their table. */
  deleted: { count: number; list: ReactNode };
}) {
  const td = useTranslations('ops.deleted');
  const [shows, setShows] = useState('current');
  const t = useTranslations('ops.billing');
  const tp = useTranslations('pager');
  const format = useFormatter();
  const [page, setPage] = useState(0);
  const basis = { basis: 'observed', basisLabel: t('observed'), notAvailableLabel: t('notAvailable') } as const;
  const { subscriptions, overdue, drafts } = view;
  const pages = Math.max(1, Math.ceil(subscriptions.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = subscriptions.slice(at * PAGE, (at + 1) * PAGE);
  return (
    <>
      <PageHeader
        title={t('title')}
        actions={
          <>
            <Link href="/ops/billing/plans" className={buttonClassName('secondary')}>
              {t('plans')}
            </Link>
            <Link href="/ops/billing/new" className={buttonClassName('primary')}>
              {t('create')}
            </Link>
          </>
        }
      />
      <div className="flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi
            {...basis}
            label={t('mrr')}
            value={view.mrrMinor === null ? null : whole(view.mrrMinor)}
            detail={view.mrrMinor !== null && t('mrrDetail')}
          />
          <Kpi
            {...basis}
            label={t('paying')}
            value={view.paying === null ? null : format.number(view.paying)}
            detail={t('payingDetail', { trials: view.trials, ending: view.ending })}
          />
          <Kpi
            {...basis}
            label={t('overdue')}
            value={overdue && format.number(overdue.count)}
            detail={overdue && t('overdueDetail', { amount: aed(overdue.minor) })}
          />
          <Kpi
            {...basis}
            label={t('drafts')}
            value={drafts === null ? null : format.number(drafts)}
            detail={drafts !== null && t('draftsDetail')}
          />
        </div>
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-section text-text">{t('subscriptions')}</h2>
          <FilterTabs
            label={t('subscriptions')}
            value={shows}
            onValueChange={setShows}
            tabs={[
              { value: 'current', label: td('current'), count: subscriptions.length },
              { value: 'deleted', label: td('tab'), count: deleted.count },
            ]}
          />
          {shows === 'deleted' ? (
            deleted.list
          ) : (
            <DataTable
              caption={t('caption')}
              columns={columns(t)}
              rows={shown}
              getRowId={(row) => row.workspaceId}
              emptyMessage={t('empty')}
              footer={
                pages > 1 && (
                  <Pager
                    page={at}
                    pages={pages}
                    onPage={setPage}
                    summary={tp('summary', {
                      from: at * PAGE + 1,
                      to: at * PAGE + shown.length,
                      total: subscriptions.length,
                    })}
                    label={tp('label')}
                    previousLabel={tp('previous')}
                    nextLabel={tp('next')}
                    status={tp('status', { page: at + 1, pages })}
                  />
                )
              }
            />
          )}
          {shows === 'current' && <p className="text-meta text-text-2">{t('exclVat')}</p>}
        </section>
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-section text-text">{t('latest')}</h2>
            <Link href={INVOICES_PAGE} className={buttonClassName('secondary')}>
              {t('all')}
            </Link>
          </div>
          <InvoicesTable rows={view.latest} label={t('latest')} />
        </section>
      </div>
    </>
  );
}

function InvoicesTable({ rows, label }: { rows: BillingOverviewView['latest']; label: string }) {
  const t = useTranslations('ops.invoices');
  return (
    <DataTable
      caption={label}
      columns={useInvoiceColumns()}
      rows={rows}
      getRowId={(row) => row.id}
      emptyMessage={t('empty')}
    />
  );
}
