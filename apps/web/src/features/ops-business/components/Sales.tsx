'use client';

// Sales (A-BizSales.dc.html, AIV-P2-223). Deviations:
// - "Download for Excel" is left out: no rule yet for what leaves the console (ticket "Not in this ticket").
// - "What people buy" has no price under a plan's name (a company's price depends on its period and places, and one value
//   goes in a cell) and no bar beside the percent.
// - "Where new sales came from" drops "sells the most": it is a claim the records do not make. It says Plus members have
//   no stored source.
// - The waterfall's own legend and axis are the chart component's.
// - Picking a month in "Sales each month" shows that month in "Why it changed".
import { useTranslations } from '@credalent/i18n/react';
import { Card, DataTable, Hbar, Kpi, PeriodBars, type DataTableColumn } from '@credalent/ui';
import { short, type BuyRow, type SalesView, type SourceRow } from '../domain/sales.ts';
import { aed, Basis, ChangeChart, useMonthName } from './SalesParts.tsx';

export function Sales({ view, picked, onPick }: { view: SalesView; picked: string; onPick: (month: string) => void }) {
  const t = useTranslations('ops.business.sales');
  const tb = useTranslations('ops.business');
  const name = useMonthName();
  const month = name(view.month);
  const shown = view.months.find((m) => m.month === picked) ?? view.months.at(-1);
  const basis = { basisLabel: tb('observed'), notAvailableLabel: tb('notAvailable'), basis: 'observed' } as const;
  const first = view.months[0];
  const last = view.months.at(-1);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          {...basis}
          label={t('kpi.sales', { month })}
          value={view.sales === null ? null : aed(view.sales)}
          detail={
            view.changePercent === null
              ? undefined
              : t('kpi.change', { percent: view.changePercent, before: name(view.months.at(-2)?.month ?? view.month) })
          }
        />
        <Kpi
          {...basis}
          basis="projection"
          basisLabel={tb('projection')}
          label={t('kpi.yearly')}
          value={view.yearly === null ? null : aed(view.yearly)}
          detail={view.yearly === null ? undefined : t('kpi.yearlyDetail', { month })}
        />
        <Kpi
          {...basis}
          label={t('kpi.average')}
          value={view.average === null ? null : aed(view.average)}
          detail={view.average === null ? undefined : t('kpi.averageDetail')}
        />
        <Kpi
          {...basis}
          label={t('kpi.new')}
          value={view.newSales === null ? null : aed(view.newSales.minor)}
          detail={
            view.newSales === null
              ? undefined
              : t('kpi.newDetail', { companies: view.newSales.companies, plus: view.newSales.plus, month })
          }
        />
      </div>

      <Card as="section" level={2} title={t('chart.title')} contentClassName="flex flex-col gap-3">
        {first && last ? (
          <>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-text-2">
              <Basis />
              <span>{t('chart.range', { from: short(first.close), to: short(last.close), month })}</span>
            </p>
            <PeriodBars
              label={t('chart.title')}
              bars={view.months.map((m) => ({ key: m.month, label: name(m.month, 'short'), value: m.close }))}
              format={short}
              missing={tb('notAvailable')}
              selected={shown?.month ?? view.month}
              onSelect={onPick}
            />
          </>
        ) : (
          <Basis kind="not-available" />
        )}
      </Card>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card
          as="section"
          level={2}
          title={t('change.title', { month: name(shown?.month ?? view.month) })}
          contentClassName="flex flex-col gap-3"
        >
          {shown ? (
            <>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-text-2">
                <Basis />
                <span>{shown.month === view.month ? t('soFar', { month }) : t('change.inAed')}</span>
              </p>
              <ChangeChart movement={shown} label={t('change.title', { month: name(shown.month) })} />
            </>
          ) : (
            <Basis kind="not-available" />
          )}
        </Card>
        <Flows view={view} />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
        <Buys rows={view.buys} month={month} />
        <Sources sources={view.sources} month={month} />
      </div>
    </div>
  );
}

function Flows({ view }: { view: SalesView }) {
  const t = useTranslations('ops.business.sales.flows');
  const ts = useTranslations('ops.business.sales');
  const name = useMonthName();
  type Row = SalesView['flows'][number];
  const columns: DataTableColumn<Row>[] = [
    {
      id: 'month',
      header: t('month'),
      cell: (row) =>
        row.month === view.month ? t('running', { month: name(row.month, 'short') }) : name(row.month, 'short'),
    },
    { id: 'came', header: t('came'), numeric: true, nowrap: true, cell: (row) => aed(row.came) },
    { id: 'went', header: t('went'), numeric: true, nowrap: true, cell: (row) => aed(row.went) },
    {
      id: 'result',
      header: t('result'),
      numeric: true,
      nowrap: true,
      cell: (row) => aed(row.came + row.went),
    },
  ];
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col gap-3">
      {view.flows.length ? (
        <>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-text-2">
            <Basis />
            <span>{ts('soFar', { month: name(view.month) })}</span>
          </p>
          <DataTable
            caption={t('title')}
            columns={columns}
            rows={view.flows}
            getRowId={(r) => r.month}
            emptyMessage=""
          />
          <p className="text-meta text-text-2">
            {view.cameForEachLost === null ? t('nothingLost') : t('ratio', { amount: view.cameForEachLost.toFixed(2) })}
          </p>
        </>
      ) : (
        <Basis kind="not-available" />
      )}
    </Card>
  );
}

function Buys({ rows, month }: { rows: BuyRow[] | null; month: string }) {
  const t = useTranslations('ops.business.sales.buys');
  const columns: DataTableColumn<BuyRow>[] = [
    { id: 'plan', header: t('plan'), cell: (row) => (row.kind === 'plan' ? row.name : t(row.kind)) },
    { id: 'who', header: t('who'), cell: (row) => t(`whoIs.${row.kind}`, { count: row.count }) },
    { id: 'minor', header: t('aMonth'), numeric: true, nowrap: true, cell: (row) => aed(row.minor) },
    { id: 'percent', header: t('part'), numeric: true, cell: (row) => t('percent', { percent: row.percent }) },
    {
      id: 'change',
      header: t('change', { month }),
      numeric: true,
      cell: (row) => (row.change > 0 ? `+${row.change}` : String(row.change)),
    },
  ];
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col gap-3">
      {rows?.length ? (
        <>
          <p className="text-meta">
            <Basis />
          </p>
          {/* shortcut: every plan on one page; add the Pager when more than ten are sold. */}
          <DataTable caption={t('title')} columns={columns} rows={rows} getRowId={(r) => r.key} emptyMessage="" />
        </>
      ) : (
        <Basis kind="not-available" />
      )}
    </Card>
  );
}

function Sources({ sources, month }: { sources: SalesView['sources']; month: string }) {
  const t = useTranslations('ops.business.sales.sources');
  const tb = useTranslations('ops.business');
  const max = Math.max(1, ...(sources?.rows.map((r: SourceRow) => r.minor) ?? []));
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col gap-3">
      {sources ? (
        <>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-text-2">
            <Basis />
            <span>{t('total', { amount: aed(sources.total), month })}</span>
          </p>
          {sources.rows.length ? (
            <Hbar
              rows={sources.rows.map((r) => ({ label: t(r.source), value: r.minor, text: short(r.minor) }))}
              max={max}
              unavailableLabel={tb('notAvailable')}
            />
          ) : (
            <p className="text-body">{t('none', { month })}</p>
          )}
          <p className="text-meta text-text-2">{t('plus')}</p>
        </>
      ) : (
        <Basis kind="not-available" />
      )}
    </Card>
  );
}
