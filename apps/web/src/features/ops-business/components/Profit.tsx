'use client';

// Profit and cash (A-BizProfit.dc.html, AIV-P2-223). Deviations from the artboard, each for want of a record:
// - "Money to come in" and late invoices read "Not yet available": no invoice is stored (#1373 to #1378), so there is
//   no "Remind them" either. "VAT we collected" reads the same, for the same reason.
// - No "Send to the accountant": sending figures outside the console is its own decision (ADR-031).
// - No "Good is over 70%" or "under 12 months": nothing records those targets.
// - The bank balance is dated by its month, not a day; the cost table has no lines under each cost ("3 people").
// - Companies and Plus members are one "new customer": the costs cannot be split between them.
// The month's form (the dialog) is ours: the artboard draws no place to type the figures.
import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Card, DataTable, Kpi, PeriodBars, ValueBasis, Waterfall, type DataTableColumn } from '@credalent/ui';
import { ArrowDown, ArrowRight, ArrowUp } from 'lucide-react';
import type { ReactNode } from 'react';
import type { MonthFormActions } from '../domain/monthForm.ts';
import type { ProfitView } from '../domain/profit.ts';
import { MonthForm } from './MonthForm.tsx';

const money = (amountMinor: number) => formatMoney({ amountMinor, currency: 'AED' }, defaultLocale);

type CostRow = { id: string; name: string; amountMinor: number; per100: number | null; total?: boolean };
const strong = (row: CostRow, text: string) => (row.total ? <b>{text}</b> : text);

function costColumns(
  t: ReturnType<typeof useTranslations<'ops.business.profit'>>,
  month: string,
  sold: boolean,
): DataTableColumn<CostRow>[] {
  const per100 = {
    id: 'per100',
    header: t('per100'),
    numeric: true,
    cell: (row: CostRow) => strong(row, String(row.per100)),
  };
  return [
    { id: 'cost', header: t('cost'), cell: (row) => <b>{row.name}</b> },
    { id: 'amount', header: month, numeric: true, cell: (row) => strong(row, money(row.amountMinor)) },
    ...(sold ? [per100] : []),
  ];
}

export function Profit({ view, form }: { view: ProfitView; form: MonthFormActions }) {
  const t = useTranslations('ops.business.profit');
  const basis = useTranslations('ops.business');
  const format = useFormatter();
  const monthName = (month: string) => format.dateTime(new Date(`${month}-01`), 'monthYear');
  const month = monthName(view.month);
  const missing = basis('notAvailable');
  const kpi = { notAvailableLabel: missing, basis: 'observed' as const, basisLabel: basis('observed') };

  const trend = () => {
    if (!view.previous || view.profitMinor === null) return undefined;
    const change = view.profitMinor - view.previous.profitMinor;
    const [way, Icon] =
      change > 0
        ? (['up', ArrowUp] as const)
        : change < 0
          ? (['down', ArrowDown] as const)
          : (['same', ArrowRight] as const);
    return (
      <span className="inline-flex items-center gap-1">
        <Icon aria-hidden="true" className="size-3.5 flex-none" />
        {t(way, { amount: money(view.previous.profitMinor), month: monthName(view.previous.month) })}
      </span>
    );
  };

  const section = (title: string, note: string | null, children: ReactNode, basisOf?: boolean) => (
    <Card as="section" title={title} level={2} contentClassName="flex flex-col gap-3">
      {(note || basisOf) && (
        <p className="flex flex-wrap items-center gap-x-3 text-meta text-text-2">
          {note}
          {basisOf && <ValueBasis basis="observed" label={basis('observed')} />}
        </p>
      )}
      {children}
    </Card>
  );
  const unavailable = (why?: string) => (
    <p className="flex flex-wrap items-center gap-2 text-body text-text-2">
      <ValueBasis basis="not-available" label={missing} />
      {why}
    </p>
  );
  const line = (label: string, value: string | null, detail?: string) => (
    <div className="flex items-center justify-between gap-4 border-t border-border pt-3">
      <dt>
        <b className="block text-body text-text">{label}</b>
        {detail && <span className="text-meta text-text-2">{detail}</span>}
      </dt>
      <dd className="text-end text-body font-bold text-text tabular-nums">
        {value ?? <ValueBasis basis="not-available" label={missing} />}
      </dd>
    </div>
  );

  const costRows: CostRow[] = view.costs
    ? [
        ...view.costs.rows.map((row) => ({ ...row, id: row.key, name: t(`costs.${row.key}`) })),
        {
          id: 'all',
          name: t('costs.all'),
          amountMinor: view.costs.totalMinor,
          per100: view.costs.per100,
          total: true,
        },
      ]
    : [];
  const sold = costRows.some((row) => row.per100 !== null);
  const columns = costColumns(t, month, sold);

  return (
    <>
      <div className="flex justify-end">
        <MonthForm form={form} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          {...kpi}
          label={t('profitIn', { month })}
          value={view.profitMinor === null ? null : money(view.profitMinor)}
          detail={trend()}
        />
        <Kpi
          {...kpi}
          label={t('direct')}
          value={view.direct ? t('percent', { value: view.direct.percent }) : null}
          detail={view.direct && money(view.direct.amountMinor)}
        />
        <Kpi
          {...kpi}
          label={t('bank')}
          value={view.bank ? money(view.bank.minor) : null}
          detail={view.bank && monthName(view.bank.month)}
        />
        <Kpi
          {...kpi}
          basis="projection"
          basisLabel={basis('projection')}
          label={t('safeFor')}
          value={
            view.safeFor === null
              ? null
              : view.safeFor.kind === 'growing'
                ? t('notShrinking')
                : t('months', { months: view.safeFor.months })
          }
          detail={t('halfSales')}
        />
      </div>

      {section(
        t('waterfall'),
        month,
        view.waterfall ? (
          <Waterfall
            label={t('waterfall')}
            format={money}
            steps={view.waterfall.map((step) => ({
              ...step,
              label: step.key === 'sales' || step.key === 'profit' ? t(step.key) : t(`costs.${step.key}`),
            }))}
          />
        ) : (
          unavailable(t('needCostsAndSales'))
        ),
        view.waterfall !== null,
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {section(
          t('history'),
          view.history.length > 0 ? t('zero') : null,
          view.history.length > 0 ? (
            <PeriodBars
              label={t('history')}
              format={money}
              missing={missing}
              bars={view.history.map((m) => ({ key: m.month, label: monthName(m.month), value: m.profitMinor }))}
            />
          ) : (
            unavailable(t('needCostsAndSales'))
          ),
          view.history.length > 0,
        )}
        {section(
          t('allCosts'),
          month,
          view.costs ? (
            <DataTable
              caption={t('allCosts')}
              columns={columns}
              rows={costRows}
              getRowId={(row) => row.id}
              emptyMessage={missing}
            />
          ) : (
            unavailable(t('noCosts'))
          ),
          view.costs !== null,
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        {section(t('toCome'), null, unavailable(t('noInvoices')))}
        {section(t('notOurs'), null, <dl>{line(t('vat'), null, t('noInvoices'))}</dl>)}
        {section(
          t('toWin'),
          month,
          view.toWin ? (
            <dl>
              {line(
                t('toWinOne'),
                money(view.toWin.costMinor),
                view.toWin.paybackMonths === null ? t('noPayback') : t('payback', { months: view.toWin.paybackMonths }),
              )}
            </dl>
          ) : (
            unavailable(t('needNew'))
          ),
          view.toWin !== null,
        )}
      </div>
    </>
  );
}
