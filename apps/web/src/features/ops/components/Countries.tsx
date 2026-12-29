'use client';

import { zoneLabel } from '@credalent/i18n';
import { useTimeZone, useTranslations } from '@credalent/i18n/react';
import {
  Breadcrumb,
  Button,
  Card,
  DataTable,
  Empty,
  FormFooter,
  PageHeader,
  Pager,
  RowActions,
  SuccessBanner,
  type DataTableColumn,
} from '@credalent/ui';
import { Archive, Percent, Plus } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  COUNTRIES_PAGE,
  HOME_COUNTRY,
  ROWS_PER_PAGE,
  type CountriesView,
  type CountryChange,
  type ListedCountry,
} from '../domain/countries.ts';
import { atNoon } from '../domain/invoices.ts';
import { CountryForm } from './CountryForm.tsx';
import { CountryStatus, useTreatment, useWho } from './CountryParts.tsx';
import { CountryPreview } from './CountryPreview.tsx';

// Stable, so a step's heading takes the focus once, when it appears, and never again while someone types.
const takeFocus = (heading: HTMLElement | null) => heading?.focus();

/**
 * Countries and VAT at /ops/billing/countries (AIV-P5-074), from the twelve A-Countries* artboards. Deviations from
 * them, each with its reason (also in the PR body):
 * - The breadcrumb starts at Master data, which links this page and has no Regions list beside it (owner, 29 Dec 2026,
 *   AIV-P1-770). No line under the title, and "Add a country" is in the bottom bar, as on every list page (owner, 27 Dec 2026, AIV-P1-764, AIV-P1-765; DESIGN.md "Bottom bar").
 * - "New rate" and "Retire" are icon row actions with their words as tooltip and name, as in every table (AIV-P1-530).
 * - The version is the master's own number, the one an invoice stores and the audit log shows; the boards count per country.
 * - Dates read "1 February 2027", and a time names its zone (the shared formats); the launch row's reason is the stored one.
 * - A reason needs at least 10 characters, as every audited reason in the console.
 * - No "Synthetic data" chip and no "Planned for later" banner: they are about the prototype. No access is the console's
 *   shared 403 page, and loading and failure are the shared ones. The pager shows its buttons from the second page on.
 * - The UAE has no "Retire" and no "Reverse charge": every customer with no billing details and candidate Plus are billed in
 *   it, and a retirement cannot be taken back.
 * - "Load the latest" goes back to the form, not the list, so what was typed is not lost.
 * - "Saved by" is the operator's name without a role: only an Owner can save.
 * - Only an Owner may open it (ADR-029, `plans.manage`), not every "Operator Admin".
 */
export function Countries(view: CountriesView) {
  const t = useTranslations('ops.countries');
  const tc = useTranslations('ops.catalogue');
  const { step, choice, done } = view;
  const words = { country: view.name ?? '' };
  const form = `form.${choice.kind}` as const;
  const title: ReactNode = step === 'list' ? t('title') : t(`${form}.title`, words);
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('breadcrumb')}
            items={[
              <Link key="0" href="/ops/master-data">
                {tc('title')}
              </Link>,
              ...(step === 'list'
                ? []
                : [
                    <Link
                      key="1"
                      href={COUNTRIES_PAGE}
                      onClick={(event) => {
                        event.preventDefault();
                        view.onCancel();
                      }}
                    >
                      {t('title')}
                    </Link>,
                  ]),
              <span key="current" className="font-bold text-text">
                {title}
              </span>,
            ]}
          />
        }
        title={
          <span key={step} tabIndex={-1} {...((step !== 'list' || done) && { ref: takeFocus })}>
            {title}
          </span>
        }
        description={step === 'form' ? t(`${form}.lead`) : step === 'preview' && t('preview.lead')}
      />
      <SuccessBanner>
        {done && (
          <>
            {t(`done.${done.status}`, { ...done, date: atNoon(done.date) })}{' '}
            <Link href="/ops/audit" className="font-bold underline">
              {t('done.audit')}
            </Link>
          </>
        )}
      </SuccessBanner>
      {step === 'list' && <CountryLists {...view} />}
      {step === 'form' && <CountryForm {...view} />}
      {step === 'preview' && <CountryPreview {...view} />}
    </>
  );
}

const nameCell = (row: ListedCountry) => (
  <span className="flex flex-col">
    <span className="font-bold text-text">{row.label}</span>
    <span className="text-meta text-text-2">{row.countryKey.toUpperCase()}</span>
  </span>
);
const statusCell = (row: ListedCountry) => <CountryStatus status={row.status} />;
const actionsCell = (onOpen: CountriesView['onOpen']) => (row: ListedCountry) =>
  row.changeable && <CountryActions row={row} onOpen={onOpen} />;

function CountryActions({ row, onOpen }: { row: ListedCountry; onOpen: CountriesView['onOpen'] }) {
  const t = useTranslations('ops.countries');
  const { countryKey } = row;
  const words = { country: row.label };
  return (
    <RowActions
      actions={[
        {
          id: 'rate',
          label: t('rate'),
          name: t('rateFor', words),
          icon: <Percent aria-hidden="true" className="size-4" />,
          onClick: () => onOpen({ kind: 'rate', countryKey }),
        },
        ...(countryKey === HOME_COUNTRY
          ? []
          : [
              {
                id: 'retire',
                label: t('retire'),
                name: t('retireFor', words),
                icon: <Archive aria-hidden="true" className="size-4" />,
                onClick: () => onOpen({ kind: 'retire', countryKey }),
              },
            ]),
      ]}
    />
  );
}

function CountryLists({ countries, history, onOpen }: CountriesView) {
  const t = useTranslations('ops.countries');
  const treatment = useTreatment();
  const who = useWho();
  const zone = zoneLabel(useTimeZone());
  const add = (
    <Button variant="primary" onClick={() => onOpen({ kind: 'add' })}>
      <Plus aria-hidden="true" className="size-4" />
      {t('add')}
    </Button>
  );
  const columns: DataTableColumn<ListedCountry>[] = [
    {
      id: 'country',
      header: t('columns.country'),
      cell: nameCell,
    },
    { id: 'treatment', header: t('columns.treatment'), nowrap: true, cell: treatment },
    { id: 'currency', header: t('columns.currency'), cell: (row) => row.currency },
    {
      id: 'effectiveFrom',
      header: t('columns.effectiveFrom'),
      nowrap: true,
      cell: (row) => t('date', { date: atNoon(row.effectiveFrom) }),
    },
    { id: 'status', header: t('columns.status'), nowrap: true, cell: statusCell },
    { id: 'version', header: t('columns.version'), numeric: true, cell: (row) => row.version },
    {
      id: 'actions',
      header: t('columns.actions'),
      actions: true,
      cell: actionsCell(onOpen),
    },
  ];
  const changes: DataTableColumn<CountryChange>[] = [
    { id: 'when', header: t('history.when'), nowrap: true, cell: ({ at }) => t('history.at', { at, zone }) },
    { id: 'who', header: t('history.who'), nowrap: true, cell: (row) => who(row.who) },
    { id: 'change', header: t('history.change'), nowrap: true, cell: (row) => t(`history.${row.kind}`) },
    { id: 'country', header: t('history.country'), cell: (row) => row.country },
    { id: 'version', header: t('history.version'), numeric: true, cell: (row) => row.version },
    { id: 'reason', header: t('history.reason'), cell: (row) => row.reason },
  ];
  if (countries.total === 0)
    return (
      <Card>
        <Empty level={2} title={t('empty')} action={add}>
          {t('emptyBody')}
        </Empty>
      </Card>
    );
  return (
    <>
      <List
        caption={t('caption')}
        columns={columns}
        list={countries}
        id={(row) => `${row.countryKey}-${row.version}`}
        stack={{ title: 'country', action: 'actions' }}
      />
      <section aria-labelledby="country-history" className="flex flex-col gap-3">
        <div>
          <h2 id="country-history" className="font-display text-section text-text">
            {t('history.title')}
          </h2>
          <p className="text-meta text-text-2">{t('history.hint')}</p>
        </div>
        <List
          caption={t('history.title')}
          columns={changes}
          list={history}
          id={(row) => String(row.version)}
          stack={{ title: 'change' }}
        />
      </section>
      <FormFooter>{add}</FormFooter>
    </>
  );
}

function List<Row>({
  caption,
  columns,
  list: { rows, page, total, onPage },
  id,
  stack,
}: {
  caption: string;
  columns: DataTableColumn<Row>[];
  list: { rows: Row[]; page: number; total: number; onPage: (page: number) => void };
  id: (row: Row) => string;
  stack: { title: string; action?: string };
}) {
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const pages = Math.ceil(total / ROWS_PER_PAGE);
  return (
    <DataTable
      caption={caption}
      columns={columns}
      rows={rows}
      getRowId={id}
      emptyMessage={null}
      stackBelow={{
        ...stack,
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      footer={
        <Pager
          page={page}
          pages={pages}
          onPage={onPage}
          summary={tp('summary', {
            from: page * ROWS_PER_PAGE + 1,
            to: page * ROWS_PER_PAGE + rows.length,
            total,
          })}
          label={tp('label')}
          previousLabel={tp('previous')}
          nextLabel={tp('next')}
          status={tp('status', { page: page + 1, pages })}
        />
      }
    />
  );
}
