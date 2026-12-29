'use client';

import { emptyValue, useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  buttonClassName,
  DataTable,
  FilterTabs,
  Kpi,
  PageHeader,
  Pager,
  RowActions,
  type DataTableColumn,
  type RowAction,
} from '@credalent/ui';
import { Bell, Download, Eye, Send } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import {
  aed,
  atNoon,
  INVOICE_FILTERS,
  INVOICES_PAGE,
  invoiceHref,
  invoicePdfHref,
  stateOf,
  type InvoiceFilter,
  type InvoiceListRow,
  type InvoiceTiles,
} from '../domain/invoices.ts';
import { InvoiceStatus } from './InvoiceStatus.tsx';

const size = 'size-4';

/** A row's actions, as icons (AInvoices). Send and the reminder open the invoice on their confirm dialog. */
function Actions({ row }: { row: InvoiceListRow }) {
  const t = useTranslations('ops.invoices.row');
  const invoice = row.number ?? t('draftOf', { customer: row.customer });
  const state = stateOf(row);
  // The server draws no PDF of a draft whose legal wording is still a placeholder (#1363).
  const noPdf = state === 'draft' && row.vatTreatment === 'reverse_charge';
  const actions: RowAction[] = [
    ...(noPdf
      ? []
      : [
          {
            id: 'download',
            label: t('download'),
            name: t('downloadName', { invoice }),
            icon: <Download aria-hidden="true" className={size} />,
            // A file, not a page: never fetched ahead.
            link: <Link href={invoicePdfHref(row) as Route} prefetch={false} />,
          },
        ]),
    ...(state === 'draft' || state === 'overdue'
      ? [
          {
            id: 'send',
            label: t(state === 'draft' ? 'send' : 'remind'),
            name: t(state === 'draft' ? 'sendName' : 'remindName', { invoice }),
            icon:
              state === 'draft' ? (
                <Send aria-hidden="true" className={size} />
              ) : (
                <Bell aria-hidden="true" className={size} />
              ),
            link: <Link href={`${invoiceHref(row)}?do=${state === 'draft' ? 'send' : 'remind'}` as Route} />,
          },
        ]
      : []),
    {
      id: 'open',
      label: t('open'),
      name: t('openName', { invoice }),
      icon: <Eye aria-hidden="true" className={size} />,
      link: <Link href={invoiceHref(row) as Route} />,
    },
  ];
  return <RowActions actions={actions} />;
}

/** The invoices table, shared by the list and the Billing page's latest invoices. */
export function useInvoiceColumns(): DataTableColumn<InvoiceListRow>[] {
  const t = useTranslations('ops.invoices');
  const format = useFormatter();
  return [
    {
      id: 'number',
      header: t('columns.number'),
      nowrap: true,
      cell: (row) => (
        <Link href={invoiceHref(row) as Route} className="font-bold text-text underline-offset-4 hover:underline">
          {row.number ?? t('noNumber')}
        </Link>
      ),
    },
    { id: 'customer', header: t('columns.customer'), cell: (row) => row.customer },
    {
      id: 'period',
      header: t('columns.period'),
      nowrap: true,
      cell: (row) => t('monthOf', { date: atNoon(row.periodFrom) }),
    },
    {
      id: 'total',
      header: t('columns.total'),
      numeric: true,
      nowrap: true,
      cell: (row) => aed(row.totalMinor),
    },
    { id: 'status', header: t('columns.status'), nowrap: true, cell: (row) => <InvoiceStatus invoice={row} /> },
    {
      id: 'due',
      header: t('columns.due'),
      nowrap: true,
      cell: (row) => (row.dueOn ? format.dateTime(atNoon(row.dueOn), 'fullDate') : emptyValue),
    },
    { id: 'actions', header: t('columns.actions'), actions: true, cell: (row) => <Actions row={row} /> },
  ];
}

/**
 * Invoices at /ops/billing/invoices (AIV-P5-048), from artboard AInvoices. Deviations, each with its reason (also in the
 * PR body):
 * - A draft has no number yet: the number is given when it is sent, so none is ever skipped (owner, 11 Dec 2026).
 * - Credit notes are rows of the same list with their own filter: the artboard has no place for them.
 * - "Send" is offered only on a draft and the reminder only on a late invoice; the artboard draws Send on every row.
 *   Both open the invoice on its confirm dialog, so the PDF is in view beside what is confirmed.
 * - No "UAE" under each customer: every customer is billed in the UAE, so it would say the same on every row (DESIGN.md).
 * - The title has no breadcrumb and no line under it, as every console list (owner, 27 Dec 2026). No assistant panel
 *   (AIV-P5-064).
 */
export function InvoicesList({
  rows,
  counts,
  tiles,
  filter,
  onFilterChange,
  page,
  pages,
  total,
  pageSize,
  month,
}: {
  /** The page of rows to show. */
  rows: InvoiceListRow[];
  counts: Record<InvoiceFilter, number>;
  tiles: InvoiceTiles;
  filter: InvoiceFilter;
  onFilterChange: (filter: string) => void;
  /** From 1. */
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  /** A day in the last whole month, for the tile's words. */
  month: string;
}) {
  const t = useTranslations('ops.invoices');
  const tp = useTranslations('pager');
  const tc = useTranslations('tableCards');
  const format = useFormatter();
  const basis = { basis: 'observed', basisLabel: t('observed'), notAvailableLabel: t('notAvailable') } as const;
  const { issued, overdue, drafts, onTime } = tiles;
  const listHref = (to: number) =>
    `${INVOICES_PAGE}?${new URLSearchParams({ ...(filter !== 'all' && { status: filter }), page: String(to) })}`;
  return (
    <>
      <PageHeader
        title={t('title')}
        actions={
          <>
            <Link href="/ops/billing/settings" className={buttonClassName('secondary')}>
              {t('settingsLink')}
            </Link>
            <Link href="/ops/billing/invoices/new" className={buttonClassName('primary')}>
              {t('create')}
            </Link>
          </>
        }
      />
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi
            {...basis}
            label={t('tiles.issued', { month: atNoon(month) })}
            value={issued && aed(issued.minor)}
            detail={issued && t('tiles.issuedDetail', { count: issued.count })}
          />
          <Kpi
            {...basis}
            label={t('tiles.overdue')}
            value={overdue && aed(overdue.minor)}
            detail={overdue && t('tiles.overdueDetail', overdue)}
          />
          <Kpi
            {...basis}
            label={t('tiles.drafts')}
            value={drafts === null ? null : format.number(drafts)}
            detail={drafts !== null && t('tiles.draftsDetail', { count: drafts })}
          />
          <Kpi
            {...basis}
            label={t('tiles.onTime')}
            value={onTime === null ? null : format.number(onTime, { style: 'percent' })}
            detail={onTime !== null && t('tiles.onTimeDetail')}
          />
        </div>
        <DataTable
          caption={t('caption')}
          columns={useInvoiceColumns()}
          rows={rows}
          getRowId={(row) => row.id}
          stackBelow={{
            title: 'number',
            action: 'actions',
            sortLabel: tc('sortLabel'),
            ascendingLabel: tc('ascending'),
            descendingLabel: tc('descending'),
          }}
          toolbar={
            <FilterTabs
              label={t('filters.label')}
              value={filter}
              onValueChange={onFilterChange}
              tabs={INVOICE_FILTERS.map((value) => ({
                value,
                label: t(`filters.${value}`),
                count: counts[value],
              }))}
            />
          }
          emptyMessage={t(filter === 'all' ? 'empty' : 'emptyFilter')}
          footer={
            pages > 1 && (
              <Pager
                page={page - 1}
                pages={pages}
                hrefFor={(to) => listHref(to + 1)}
                renderLink={(href, props) => <Link href={href as Route} {...props} />}
                summary={tp('summary', {
                  from: (page - 1) * pageSize + 1,
                  to: (page - 1) * pageSize + rows.length,
                  total,
                })}
                label={tp('label')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page, pages })}
              />
            )
          }
        />
        <p className="text-meta text-text-2">{t('footer')}</p>
      </div>
    </>
  );
}
