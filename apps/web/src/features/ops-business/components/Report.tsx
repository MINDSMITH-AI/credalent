'use client';

// The monthly report (A-BizReport.dc.html, AIV-P2-224). Deviations: nothing is emailed, so there is no "Send now", "Who
// gets it" or "Send it" (its own owner decision), and "PDF" is the browser's own print; "Decide in January" has no rule
// yet; rows with no stored goal show none ("Paying companies" has no goal; "New companies" and "Companies that left" do,
// so they are rows); "AI cost for each candidate" has no record; "went well" and "needs work" come from the month before
// and the goals only; earlier months are links in the address.
import { defaultLocale, formatAmount, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  DataTable,
  NotAvailable,
  PeriodBars,
  StatusBadge,
  ValueBasis,
  type DataTableColumn,
} from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ReportView, Row, Unit } from '../domain/report.ts';

type T = ReturnType<typeof useTranslations<'ops.business'>>;
type Format = ReturnType<typeof useFormatter>;

const money = (amountMinor: number) => formatMoney({ amountMinor, currency: 'AED' }, defaultLocale);

/** A figure as the table shows it: money without the currency, which the report states once. */
function amount(t: T, format: Format, n: number, unit: Unit) {
  if (unit === 'money') return formatAmount({ amountMinor: n, currency: 'AED' }, defaultLocale);
  return unit === 'minutes' ? t('report.minutes', { count: n }) : format.number(n);
}

function change(t: T, format: Format, row: Row) {
  if (row.change === null || row.verdict === null) return null;
  if (row.verdict === 'same') return t('report.same');
  const by =
    row.changePercent === null
      ? amount(t, format, Math.abs(row.change), row.unit)
      : t('report.percent', { value: format.number(Math.abs(row.changePercent)) });
  return t(`report.${row.verdict}`, { arrow: row.change > 0 ? '▲' : '▼', by });
}

function reportColumns(
  t: T,
  format: Format,
  hasGoals: boolean,
  name: string,
  before: string,
  missing: ReactNode,
): DataTableColumn<Row>[] {
  return [
    { id: 'figure', header: t('report.figure'), cell: (r) => <b>{t(`report.rows.${r.id}`)}</b> },
    {
      id: 'value',
      header: name,
      numeric: true,
      cell: (r) => (r.value === null ? missing : <b>{amount(t, format, r.value, r.unit)}</b>),
    },
    {
      id: 'previous',
      header: before,
      numeric: true,
      cell: (r) =>
        r.previous === null ? <NotAvailable label={t('notAvailable')} /> : amount(t, format, r.previous, r.unit),
    },
    {
      id: 'change',
      header: t('report.change'),
      numeric: true,
      nowrap: true,
      cell: (r) => change(t, format, r) ?? <NotAvailable label={t('notAvailable')} />,
    },
    ...(hasGoals
      ? [
          {
            id: 'goal',
            header: t('report.goal'),
            numeric: true,
            cell: (r: Row) =>
              r.goal === null ? <NotAvailable label={t('report.noGoal')} /> : amount(t, format, r.goal, r.unit),
          },
          {
            id: 'status',
            header: t('report.status'),
            cell: (r: Row) =>
              r.short === null ? null : r.short === 0 ? (
                <StatusBadge status="supported" label={t('report.reached')} />
              ) : (
                <StatusBadge
                  status="needsValidation"
                  label={t(r.id === 'lostCompanies' ? 'report.over' : 'report.short', {
                    by: amount(t, format, r.short, r.unit),
                  })}
                />
              ),
          },
        ]
      : []),
  ];
}

export function Report({ view }: { view: ReportView }) {
  const t = useTranslations('ops.business');
  const format = useFormatter();
  const month = (value: string, width: 'long' | 'short' = 'long') =>
    format.dateTime(new Date(`${value}-01T12:00:00Z`), { month: width, year: 'numeric' });
  const name = month(view.month);
  const before = month(view.previousMonth);
  const missing = <ValueBasis basis="not-available" label={t('notAvailable')} />;
  const columns = reportColumns(t, format, view.hasGoals, name, before, missing);

  const sentence = ({ row, why }: ReportView['well'][number]) => {
    const figure = t(`report.rows.${row.id}`);
    if (why === 'change')
      return t('report.againstBefore', { figure, change: change(t, format, row) ?? '', month: before });
    return row.short === 0
      ? t('report.goalReached', { figure })
      : t(row.id === 'lostCompanies' ? 'report.goalOver' : 'report.goalShort', {
          figure,
          by: amount(t, format, row.short as number, row.unit),
        });
  };
  const list = (title: string, items: ReportView['well']) => (
    <div className="flex flex-col gap-2">
      <h3 className="font-display text-section text-text">{title}</h3>
      {items.length ? (
        <ul className="flex list-disc flex-col gap-1 ps-5">
          {items.map((item) => (
            <li key={`${item.row.id}-${item.why}`}>{sentence(item)}</li>
          ))}
        </ul>
      ) : (
        <p className="text-text-2">{t('report.nothing')}</p>
      )}
    </div>
  );

  const headline = [
    view.profitNote && t(`report.${view.profitNote}`),
    view.salesPercent !== null &&
      t(view.salesPercent > 0 ? 'report.grew' : view.salesPercent < 0 ? 'report.fell' : 'report.flat', {
        value: format.number(Math.abs(view.salesPercent)),
      }),
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <div className="flex flex-wrap justify-end gap-2 print:hidden">
        <Button variant="primary" onClick={() => window.print()}>
          {t('report.pdf')}
        </Button>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] print:block">
        <Card contentClassName="flex flex-col gap-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-meta text-text-2">{t('report.eyebrow')}</span>
              <h2 className="font-display text-title text-text">{name}</h2>
              {headline && <p className="text-body text-text-2">{headline}</p>}
              {view.current && <p className="text-meta text-text-2">{t('report.soFar')}</p>}
              {!view.hasGoals && <p className="text-meta text-text-2">{t('report.noGoals', { month: name })}</p>}
            </div>
            <span className="text-meta text-text-2">{t('report.money')}</span>
          </div>
          <DataTable
            caption={t('report.tableCaption', { month: name })}
            columns={columns}
            rows={view.rows}
            getRowId={(r) => r.id}
            emptyMessage={t('notAvailable')}
            footer={<ValueBasis basis="observed" label={t('observed')} />}
          />
          <div className="flex flex-col gap-2 break-inside-avoid">
            <h3 className="font-display text-section text-text">{t('report.chart')}</h3>
            {view.sales.length ? (
              <PeriodBars
                label={t('report.chart')}
                bars={view.sales.map((s) => ({ key: s.month, label: month(s.month, 'short'), value: s.value }))}
                format={money}
                missing={t('notAvailable')}
              />
            ) : (
              missing
            )}
          </div>
          <div className="grid gap-5 break-inside-avoid md:grid-cols-2">
            {list(t('report.wellTitle'), view.well)}
            {list(t('report.workTitle'), view.work)}
          </div>
          <p className="text-meta text-text-2">{t('report.rule', { month: before })}</p>
        </Card>
        <Card contentClassName="flex flex-col gap-1" className="print:hidden">
          <h2 className="font-display text-section text-text">{t('report.otherMonths')}</h2>
          {view.otherMonths.length ? (
            <ul className="flex flex-col">
              {view.otherMonths.map((other) => (
                <li key={other} className="border-t border-border">
                  <Link
                    href={{
                      pathname: '/ops/business/report',
                      query: { month: other, ...(view.real && { real: '1' }) },
                    }}
                    className="flex min-h-11 items-center font-bold text-action-text underline underline-offset-2"
                  >
                    {month(other)}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-text-2">{t('report.noOtherMonths')}</p>
          )}
        </Card>
      </div>
    </>
  );
}
