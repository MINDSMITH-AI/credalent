'use client';

// "Pilot, today" (A-BizPilot.dc.html). Deviations:
// - no price anywhere (#703): "If 9 of 14 say yes" has no sums, and says the answers are not recorded yet;
// - "Candidates assessed" and "What it costs us" are left out (ticket AIV-P2-222: no rule or record yet), and so are
//   "Scores with proof", the plan fit under each company, "We think", "Before you can charge", "Ask each company these
//   3" and "Write to all 14" (the owner to decide);
// - "Sales AED 0" reads "None yet", and only in the pilot;
// - "Live jobs" is "Jobs": the count holds every stage. "They use it" is the days of the last 7 with AI work;
// - "Opened the workspace this week" is said once above the table: nobody's opening is recorded;
// - all companies are in the table, 10 a page, not "4 of 14 shown";
// - the Owner's decision day form sits in the note; the artboard draws none.
import type { Messages } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Card, DataTable, Kpi, Note, NotAvailable, Pager, type DataTableColumn } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { PilotView } from '../domain/pilot.ts';

type Row = PilotView['rows'][number];
type ColumnId = keyof Messages['ops']['business']['pilot']['columns'];

function DaysCell({ days }: { days: number | null }) {
  const t = useTranslations('ops.business');
  return days ?? <NotAvailable label={t('notAvailable')} />;
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header' | 'basis'> & { id: ColumnId; observed?: true })[] = [
  { id: 'company', cell: (row) => <b>{row.name}</b> },
  { id: 'jobs', observed: true, numeric: true, cell: (row) => row.jobs },
  { id: 'people', observed: true, numeric: true, cell: (row) => row.members },
  { id: 'days', observed: true, numeric: true, cell: (row) => <DaysCell days={row.activeDays} /> },
];

export function Pilot({
  view,
  real = false,
  decide,
}: {
  view: PilotView;
  /** Whether the example rows are left out, kept in the pager's links. */
  real?: boolean;
  /** The decision day form, for the Owner alone. */
  decide?: ReactNode;
}) {
  const t = useTranslations('ops.business.pilot');
  const ts = useTranslations('ops.business');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const format = useFormatter();
  const date = (iso: string) => format.dateTime(new Date(`${iso}T00:00:00Z`), 'fullDate');
  const { decisionOn, daysLeft } = view;
  const columns: DataTableColumn<Row>[] = cells.map(({ observed, ...column }) => ({
    ...column,
    header: t(`columns.${column.id}`),
    ...(observed && { basis: { kind: 'observed' as const, label: ts('observed') } }),
  }));
  return (
    <div className="flex flex-col gap-6">
      <Card contentClassName="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="font-bold text-text">
            {daysLeft === null
              ? t('days.none', { notAvailable: ts('notAvailable') })
              : daysLeft < 0
                ? t('days.past')
                : t('days.left', { days: daysLeft })}
          </p>
          {decisionOn && (
            <p className="text-body text-text-2">
              {daysLeft !== null && daysLeft < 0
                ? t('days.was', { date: date(decisionOn) })
                : t('days.choose', { date: date(decisionOn) })}
            </p>
          )}
        </div>
        {decide}
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label={t('companies')}
          value={format.number(view.total)}
          basis="observed"
          basisLabel={ts('observed')}
          notAvailableLabel={ts('notAvailable')}
          detail={view.pilot ? t('allFree') : undefined}
        />
        {view.pilot && (
          <Kpi
            label={t('sales')}
            value={t('noneYet')}
            basis="observed"
            basisLabel={ts('observed')}
            notAvailableLabel={ts('notAvailable')}
            detail={t('salesStart')}
          />
        )}
      </div>
      <section aria-labelledby="pilot-pay" className="flex flex-col gap-3">
        <h2 id="pilot-pay" className="font-display text-section text-text">
          {t('table.title')}
        </h2>
        <p className="text-body text-text-2">{t('table.opened', { notAvailable: ts('notAvailable') })}</p>
        <DataTable
          caption={t('table.caption')}
          columns={columns}
          rows={view.rows}
          getRowId={(row) => row.id}
          emptyMessage={t('table.empty')}
          stackBelow={{
            title: 'company',
            sortLabel: tc('sortLabel'),
            ascendingLabel: tc('ascending'),
            descendingLabel: tc('descending'),
          }}
          footer={
            view.pages > 1 && (
              <Pager
                page={view.page}
                pages={view.pages}
                hrefFor={(to) => `/ops/business/pilot?page=${to + 1}${real ? '&real=1' : ''}`}
                renderLink={(href, props) => <Link href={href as Route} {...props} />}
                label={tp('label')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page: view.page + 1, pages: view.pages })}
              />
            )
          }
        />
      </section>
      <Card as="section" title={t('yes.title')} level={2} contentClassName="flex flex-col gap-3">
        <Note>{t('yes.body', { notAvailable: ts('notAvailable') })}</Note>
      </Card>
    </div>
  );
}
