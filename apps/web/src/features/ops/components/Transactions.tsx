'use client';

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Chip,
  DataTable,
  Input,
  Kpi,
  Label,
  PageHeader,
  Pager,
  Toolbar,
  type DataTableColumn,
} from '@credalent/ui';
import { FileMinus } from 'lucide-react';
import Form from 'next/form';
import type { Route } from 'next';
import Link from 'next/link';
import { aed, atNoon, invoiceHref } from '../domain/invoices.ts';
import {
  TRANSACTION_TYPES,
  TRANSACTIONS_PAGE,
  transactionsHref,
  type TransactionFilters,
} from '../domain/transactionFilters.ts';
import type { Transaction, transactionsView } from '../domain/transactions.ts';
import { FormSelect } from './FormSelect.tsx';
import { InvoiceStatus } from './InvoiceStatus.tsx';

function useTransactionColumns(): DataTableColumn<Transaction>[] {
  const t = useTranslations('ops.transactions');
  const format = useFormatter();
  const numberOf = ({ type, row }: Transaction) => {
    const number = row.number ?? '';
    if (type === 'payment') return t('paymentOf', { reference: row.paidReference ?? '', invoice: number });
    return type === 'credit_note' ? t('against', { number, invoice: row.credits?.number ?? '' }) : number;
  };
  return [
    {
      id: 'date',
      header: t('columns.date'),
      nowrap: true,
      cell: ({ day }) => format.dateTime(atNoon(day), 'fullDate'),
    },
    { id: 'company', header: t('columns.company'), cell: ({ row }) => row.customer },
    { id: 'type', header: t('columns.type'), nowrap: true, cell: ({ type }) => t(`types.${type}`) },
    {
      id: 'number',
      header: t('columns.number'),
      cell: (one) => (
        <Link href={invoiceHref(one.row) as Route} className="font-bold text-text underline-offset-4 hover:underline">
          {numberOf(one)}
        </Link>
      ),
    },
    {
      id: 'amount',
      header: t('columns.amount'),
      numeric: true,
      nowrap: true,
      cell: ({ amountMinor }) => aed(amountMinor),
    },
    {
      id: 'status',
      header: t('columns.status'),
      nowrap: true,
      cell: ({ type, row }) =>
        type === 'credit_note' ? (
          <Chip icon={<FileMinus aria-hidden="true" className="size-3.5" />}>{t('issued')}</Chip>
        ) : (
          // A payment's own status is paid, whatever was credited since.
          <InvoiceStatus
            invoice={type === 'payment' ? { kind: 'invoice', status: 'paid', overdueDays: 0, credited: 'none' } : row}
          />
        ),
    },
  ];
}

/**
 * Transactions at /ops/billing/transactions (AIV-P2-246): invoices, credit notes and payments by date, read-only.
 * Deviation: the design's A-Payments artboard is not in the repository, so the picture in the ticket (#2133) is the spec.
 * Where this differs from that picture:
 * - The title has no "Subscription >" breadcrumb, as every console list (owner, 27 Dec 2026).
 * - Each total is its own card with its "Observed" marker and "incl. VAT", and "Paid" says it is worked out.
 * - "Apply" and "Clear filters" send and reset the filters, which are in the address.
 * - The column is "Amount incl. VAT".
 * - A payment and a credit note name their invoice too, and an invoice taken back says so beside its status, as on the
 *   invoices list.
 * - Lines it does not draw: what the totals cover, how a payment is worked out, that Candidate Plus is left out, and
 *   that nothing is changed here.
 * - The dates are the browser's own date fields, shown in its format.
 * - A type with nothing in a period that has other events has its own empty words.
 */
export function Transactions({
  filters,
  companies,
  view: { totals, rows, page, pages, total },
  pageSize,
  formKey,
}: {
  /** New on every server render, see the form's key. */
  formKey: string;
  filters: TransactionFilters;
  companies: { id: string; name: string }[];
  view: ReturnType<typeof transactionsView>;
  pageSize: number;
}) {
  const t = useTranslations('ops.transactions');
  const tp = useTranslations('pager');
  const tc = useTranslations('tableCards');
  const columns = useTransactionColumns();
  const basis = { basis: 'observed', basisLabel: t('observed'), notAvailableLabel: t('notAvailable') } as const;

  return (
    <>
      <PageHeader title={t('title')} />
      <div className="flex flex-col gap-4">
        <search>
          <Form
            action={TRANSACTIONS_PAGE}
            aria-label={t('filters')}
            // Uncontrolled fields: every navigation starts a new form, so they show the dates used. Keyed on the filters or
            // the address, a corrected or repeated one would keep what was typed.
            key={formKey}
          >
            <Toolbar
              label={t('filters')}
              end={
                <>
                  {(['from', 'to'] as const).map((name) => (
                    <span key={name} className="flex items-center gap-2 max-md:w-full">
                      <Label htmlFor={`ops-transactions-${name}`}>{t(name)}</Label>
                      <Input
                        id={`ops-transactions-${name}`}
                        type="date"
                        name={name}
                        defaultValue={filters[name]}
                        className="w-44 max-md:w-full"
                      />
                    </span>
                  ))}
                  <FormSelect
                    name="type"
                    label={t('type')}
                    value={filters.type ?? ''}
                    options={[
                      { value: '', label: t('allTypes') },
                      ...TRANSACTION_TYPES.map((value) => ({ value, label: t(`types.${value}`) })),
                    ]}
                  />
                  <FormSelect
                    name="company"
                    label={t('company')}
                    value={filters.company ?? ''}
                    options={[
                      { value: '', label: t('allCompanies') },
                      ...companies.map(({ id, name }) => ({ value: id, label: name })),
                    ]}
                  />
                  <Button type="submit" variant="secondary">
                    {t('apply')}
                  </Button>
                  <Link href={TRANSACTIONS_PAGE} className={buttonClassName('ghost')}>
                    {t('clear')}
                  </Link>
                </>
              }
            />
          </Form>
        </search>
        <div className="grid gap-4 sm:grid-cols-3">
          {(['invoiced', 'credited', 'paid'] as const).map((tile) => (
            <Kpi
              key={tile}
              {...basis}
              label={t(`tiles.${tile}`)}
              value={totals && aed(totals[`${tile}Minor`])}
              // The paid amount is not stored (AGENTS.md 1.7): the figure says it is derived.
              detail={tile === 'paid' && totals && t('paidDetail')}
            />
          ))}
        </div>
        <p className="text-meta text-text-2">{t('totalsNote')}</p>
        <DataTable
          caption={t('caption')}
          columns={columns}
          rows={rows}
          getRowId={({ type, row }) => `${type}:${row.id}`}
          stackBelow={{
            title: 'number',
            sortLabel: tc('sortLabel'),
            ascendingLabel: tc('ascending'),
            descendingLabel: tc('descending'),
          }}
          // Totals mean the period has events, so no row is the type filter's doing.
          emptyMessage={t(totals ? 'emptyType' : filters.company ? 'emptyCompany' : 'empty')}
          footer={
            pages > 1 && (
              <Pager
                page={page - 1}
                pages={pages}
                hrefFor={(to) => transactionsHref(filters, to + 1)}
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
        <div className="flex flex-col gap-1 text-meta text-text-2">
          <p>{t('paymentNote')}</p>
          <p>{t('plusNote')}</p>
          <p>{t('correctNote')}</p>
        </div>
      </div>
    </>
  );
}
