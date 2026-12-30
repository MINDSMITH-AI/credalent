'use client';

import { emptyValue, useFormatter, useTranslations } from '@credalent/i18n/react';
import { DataTable, Pager, type DataTableColumn } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { atNoon, type InvoiceListRow } from '../domain/invoices.ts';
import { useInvoiceColumns } from './InvoicesList.tsx';

/**
 * One company's invoices and credit notes (AIV-P2-245), with the list's own columns. On neither workspace artboard
 * (a deviation): no customer column, and the day paid and the bank's reference in place of the due day.
 */
export function CompanyInvoices({
  rows,
  page,
  pages,
  total,
  pageSize,
  base,
}: {
  /** The page of rows to show. */
  rows: InvoiceListRow[];
  /** From 1. */
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  /** The tab's address. */
  base: string;
}) {
  const t = useTranslations('ops.invoices');
  const tp = useTranslations('pager');
  const tc = useTranslations('tableCards');
  const format = useFormatter();
  const listed = useInvoiceColumns();
  const day = (iso: string | null) => (iso ? format.dateTime(atNoon(iso), 'fullDate') : emptyValue);
  const own: DataTableColumn<InvoiceListRow>[] = [
    { id: 'issued', header: t('columns.issued'), nowrap: true, cell: (row) => day(row.issuedOn) },
    { id: 'paidOn', header: t('columns.paidOn'), nowrap: true, cell: (row) => day(row.paidOn) },
    { id: 'reference', header: t('columns.reference'), cell: (row) => row.paidReference ?? emptyValue },
  ];
  const columns = ['number', 'issued', 'total', 'status', 'paidOn', 'reference', 'actions'].flatMap((id) =>
    [...listed, ...own].filter((column) => column.id === id),
  );
  return (
    <DataTable
      caption={t('companyCaption')}
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      emptyMessage={t('emptyCompany')}
      stackBelow={{
        title: 'number',
        action: 'actions',
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      footer={
        pages > 1 && (
          <Pager
            page={page - 1}
            pages={pages}
            hrefFor={(to) => `${base}?page=${to + 1}`}
            renderLink={(href, props) => <Link href={href as Route} prefetch={false} {...props} />}
            summary={tp('summary', { from: (page - 1) * pageSize + 1, to: (page - 1) * pageSize + rows.length, total })}
            label={tp('label')}
            previousLabel={tp('previous')}
            nextLabel={tp('next')}
            status={tp('status', { page, pages })}
          />
        )
      }
    />
  );
}
