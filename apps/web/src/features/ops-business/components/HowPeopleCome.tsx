'use client';

// How people come (A-BizFunnel.dc.html, AIV-P2-224). Deviations, each because no record holds it: no "Try this" advice
// and no "Most are lost at the first step" line (no rule yet); "Applied for a job", "Saw Plus" and "Stopped at the card
// page" read "Not yet available"; "Used it in week one" is known only while every company of the month is in its first
// week; "New customers" counts paying companies, as a Plus member has no source; the advice under the table is left to
// naming the dearest source. The table of sources has five rows, so it has no pager.
import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Card, DataTable, ValueBasis, type DataTableColumn } from '@credalent/ui';
import type { ReactNode } from 'react';
import type { HowPeopleComeView, Step } from '../domain/howPeopleCome.ts';

const money = (amountMinor: number) => formatMoney({ amountMinor, currency: 'AED' }, defaultLocale);

type T = ReturnType<typeof useTranslations<'ops.business'>>;
type Format = ReturnType<typeof useFormatter>;
type Row = HowPeopleComeView['sources']['rows'][number];

function stepColumns(t: T, format: Format, missing: ReactNode): DataTableColumn<Step>[] {
  return [
    { id: 'step', header: t('people.step'), cell: (s) => <b>{t(`people.steps.${s.id}`)}</b> },
    {
      id: 'of100',
      header: t('people.of100'),
      cell: (s) => {
        if (s.id === 'visited') return <span className="text-text-2">{t('people.start')}</span>;
        if (s.of100 === null) return missing;
        return (
          <span className="flex min-w-32 items-center gap-2.5">
            <span aria-hidden="true" className="h-4 flex-1 rounded-e-xs bg-surface-subtle">
              <span className="block h-full rounded-e-xs bg-action" style={{ width: `${Math.min(s.of100, 100)}%` }} />
            </span>
            <b className="w-10 tabular-nums">
              {format.number(s.of100, { maximumFractionDigits: s.of100 < 10 ? 1 : 0 })}
            </b>
          </span>
        );
      },
    },
    {
      id: 'people',
      header: t('people.people'),
      numeric: true,
      cell: (s) => (s.people === null ? missing : <b>{format.number(s.people)}</b>),
    },
  ];
}

function sourceColumns(
  t: T,
  format: Format,
  missing: ReactNode,
  sources: HowPeopleComeView['sources'],
): DataTableColumn<Row>[] {
  const number = (n: number) => format.number(n);
  const optional = (n: number | null, as: (n: number) => string = number) => (n === null ? missing : as(n));
  return [
    { id: 'from', header: t('people.from'), cell: (r) => <b>{t(`people.sources.${r.id}`)}</b> },
    ...(sources.showVisits
      ? [
          { id: 'visits', header: t('people.visits'), numeric: true, cell: (r: Row) => number(r.visits) },
          { id: 'signUps', header: t('people.signUps'), numeric: true, cell: (r: Row) => number(r.signUps) },
        ]
      : []),
    ...(sources.showCustomers
      ? [{ id: 'new', header: t('people.newCustomers'), numeric: true, cell: (r: Row) => optional(r.customers) }]
      : []),
    ...(sources.showSpend
      ? [
          { id: 'spent', header: t('people.spent'), numeric: true, cell: (r: Row) => optional(r.spentMinor, money) },
          {
            id: 'each',
            header: t('people.perCustomer'),
            numeric: true,
            cell: (r: Row) => optional(r.perCustomerMinor, money),
          },
        ]
      : []),
  ];
}

export function HowPeopleCome({ view }: { view: HowPeopleComeView }) {
  const t = useTranslations('ops.business');
  const format = useFormatter();
  const { sources, trials } = view;
  const number = (n: number) => format.number(n);
  const day = (value: string) => format.dateTime(new Date(`${value}T12:00:00Z`), 'dayMonthLong');
  const month = format.dateTime(new Date(`${view.month}-01T12:00:00Z`), { month: 'long', year: 'numeric' });
  const observed = <ValueBasis basis="observed" label={t('observed')} />;
  const missing = <ValueBasis basis="not-available" label={t('notAvailable')} />;

  const path = (id: 'companies' | 'candidates') => (
    <Card flush>
      <h2 className="px-6 pt-5 pb-3 font-display text-section text-text">{t(`people.${id}`)}</h2>
      <DataTable
        caption={t(`people.${id}`)}
        columns={stepColumns(t, format, missing)}
        rows={view[id]}
        getRowId={(s) => s.id}
        emptyMessage={t('notAvailable')}
        footer={observed}
      />
    </Card>
  );

  const columns = sourceColumns(t, format, missing, sources);
  const notes = [
    !sources.showVisits && t('people.noVisits'),
    sources.money && !sources.showSpend && t('people.noSpend', { month }),
    sources.showVisits && t('people.signUpNote'),
    sources.unknown > 0 && t('people.unknown', { count: sources.unknown }),
    sources.dearest && t('people.dearest', { source: t(`people.sources.${sources.dearest}`) }),
  ].filter((note): note is string => Boolean(note));

  const card = (label: string, value: string | null, detail?: string) => (
    <Card contentClassName="flex flex-col gap-1">
      <span className="text-label text-text-2">{label}</span>
      {value === null ? missing : <span className="text-metric text-text tabular-nums">{value}</span>}
      {value !== null && observed}
      {detail && <span className="text-meta text-text-2">{detail}</span>}
    </Card>
  );

  return (
    <>
      <p className="text-meta text-text-2">{t('people.month', { month })}</p>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {path('companies')}
        {path('candidates')}
      </div>
      <Card flush>
        <h2 className="px-6 pt-5 pb-3 font-display text-section text-text">{t('people.whereTitle')}</h2>
        {sources.spentMinor !== null && (
          <p className="px-6 pb-2 text-meta text-text-2">
            {t('people.spentTotal', { amount: money(sources.spentMinor) })}
          </p>
        )}
        {columns.length > 1 && (
          <DataTable
            caption={t('people.whereTitle')}
            columns={columns}
            rows={sources.rows}
            getRowId={(r) => r.id}
            emptyMessage={t('notAvailable')}
            footer={observed}
          />
        )}
        {notes.map((note) => (
          <p key={note} className="border-t border-border px-6 py-3 text-meta text-text-2">
            {note}
          </p>
        ))}
      </Card>
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {card(
          t('people.trialsRunning'),
          trials && number(trials.running),
          trials?.nextEndsOn ? t('people.nextEnds', { day: day(trials.nextEndsOn) }) : undefined,
        )}
        {card(
          t('people.trialToPaying'),
          view.daysToPay === null ? null : t('people.days', { count: view.daysToPay }),
          view.daysToPay === null ? undefined : t('people.usualTime'),
        )}
        {card(t('people.needHelp'), trials && number(trials.needHelp), trials ? t('people.noJob') : undefined)}
        {card(t('people.cardPage'), null)}
      </div>
    </>
  );
}
