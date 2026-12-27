'use client';

// Customers: coming and staying (A-BizCust.dc.html, AIV-P2-223). Deviations from the artboard, each for want of a record:
// - "Free accounts" reads "Not yet available": the dashboard's records hold no free candidate accounts.
// - "Would you tell a friend?" reads "Not yet available": there is no survey.
// - "What keeps a company" and "What keeps a Plus member" are left out: nothing records what is compared.
// - Companies give no reason for leaving; only Plus members do. No note under the cohort about a feature's release.
// - "How each company is doing" shows people, jobs and active days, with a status from the stated rule; no support or
//   payment column (no invoice is stored) and no Call or Offer button. It is paged, not "4 of 41".
import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  Card,
  Chip,
  DataTable,
  Hbar,
  Kpi,
  NotAvailable,
  Pager,
  SegmentedControl,
  ValueBasis,
  type ChipTone,
  type DataTableColumn,
} from '@credalent/ui';
import { CircleAlert, CircleCheck, CircleHelp, Eye } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { COHORT_MONTHS, type Cohort, type CompanyRow, type CustomersView, type Health } from '../domain/customers.ts';

const PAGE_SIZE = 10;
const looks: Record<Health, [ChipTone, typeof Eye]> = {
  may_leave: ['err', CircleAlert],
  watch: ['warn', Eye],
  unknown: ['neutral', CircleHelp],
  healthy: ['ok', CircleCheck],
};

type Translate = ReturnType<typeof useTranslations<'ops.business.customers'>>;

function Unavailable({ label, why }: { label: string; why?: string }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-body text-text-2">
      <ValueBasis basis="not-available" label={label} />
      {why}
    </p>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card as="section" title={title} level={2} contentClassName="flex flex-col gap-3">
      {children}
    </Card>
  );
}

// A column that would say "Not yet available" on every row is said once above the table and left out.
function companyColumns(
  t: Translate,
  missing: string,
  anyUse: boolean,
  anyPaying: boolean,
): DataTableColumn<CompanyRow>[] {
  return [
    {
      id: 'company',
      header: t('company'),
      cell: (row) => (
        <>
          <b className="block">{row.name}</b>
          <span className="text-meta text-text-2">
            {row.trialDaysLeft === null ? row.plan : t('trial', { days: row.trialDaysLeft })}
          </span>
        </>
      ),
    },
    ...(anyPaying
      ? [
          {
            id: 'net',
            header: t('aMonth'),
            numeric: true,
            nowrap: true,
            cell: (row: CompanyRow) =>
              row.netMinor === null ? (
                <NotAvailable label={t('paysNothing')} />
              ) : (
                formatMoney({ amountMinor: row.netMinor, currency: 'AED' }, defaultLocale)
              ),
          },
        ]
      : []),
    { id: 'people', header: t('people'), numeric: true, cell: (row) => row.members },
    { id: 'jobs', header: t('jobs'), numeric: true, cell: (row) => row.jobs },
    ...(anyUse
      ? [
          {
            id: 'days',
            header: t('activeDays'),
            numeric: true,
            cell: (row: CompanyRow) =>
              row.activeDays === null ? <NotAvailable label={missing} /> : t('ofSeven', { days: row.activeDays }),
          },
          {
            id: 'health',
            header: t('weThink'),
            nowrap: true,
            cell: (row: CompanyRow) => {
              const [tone, Icon] = looks[row.health];
              return (
                <Chip tone={tone} icon={<Icon aria-hidden="true" />}>
                  {t(`health.${row.health}`)}
                </Chip>
              );
            },
          },
        ]
      : []),
  ];
}

export function Customers({ view }: { view: CustomersView }) {
  const t = useTranslations('ops.business.customers');
  const basis = useTranslations('ops.business');
  const tp = useTranslations('pager');
  const format = useFormatter();
  const [who, setWho] = useState<'companies' | 'plus'>('companies');
  const [asked, setPage] = useState(0);
  const missing = basis('notAvailable');
  const monthName = (month: string) => format.dateTime(new Date(`${month}-01`), 'monthYear');
  const observed = <ValueBasis basis="observed" label={basis('observed')} />;
  const { totals } = view;
  const kpi = { notAvailableLabel: missing, basis: 'observed' as const, basisLabel: basis('observed') };
  const cameLeft = (n: { came: number; left: number }) => t('cameLeft', { came: n.came, left: n.left });

  const rows = view.cohorts[who];
  const oldest = rows.find((row) => row.kept[1] !== null);
  const reached = oldest ? oldest.kept.findLastIndex((value) => value !== null) : 0;

  const pages = Math.max(1, Math.ceil(view.companies.length / PAGE_SIZE));
  const page = Math.min(asked, pages - 1);
  const anyUse = view.companies.some((row) => row.activeDays !== null);
  const anyPaying = view.companies.some((row) => row.netMinor !== null);
  const columns = companyColumns(t, missing, anyUse, anyPaying);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          {...kpi}
          label={t('paying')}
          value={totals ? format.number(totals.paying) : null}
          detail={
            totals &&
            totals.change !== null &&
            t(totals.change > 0 ? 'more' : totals.change < 0 ? 'fewer' : 'same', {
              count: Math.abs(totals.change),
              month: monthName(totals.previousMonth),
            })
          }
        />
        <Kpi
          {...kpi}
          label={t('companies')}
          value={totals ? format.number(totals.companies.now) : null}
          detail={totals && cameLeft(totals.companies)}
        />
        <Kpi
          {...kpi}
          label={t('plus')}
          value={totals ? format.number(totals.plus.now) : null}
          detail={totals && cameLeft(totals.plus)}
        />
        <Kpi {...kpi} label={t('free')} value={null} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title={t('stay')}>
          <SegmentedControl
            legend={<span className="sr-only">{t('who')}</span>}
            value={who}
            onValueChange={(next) => setWho(next === 'plus' ? 'plus' : 'companies')}
            options={[
              { value: 'companies', label: t('companies') },
              { value: 'plus', label: t('plus') },
            ]}
          />
          {rows.length > 0 ? (
            <>
              <p className="flex flex-wrap items-center gap-x-3 text-meta text-text-2">
                {t('stayAbout')}
                {observed}
              </p>
              <DataTable
                caption={t(who === 'plus' ? 'stayPlus' : 'stayCompanies')}
                columns={[
                  { id: 'month', header: t('joinedIn'), nowrap: true, cell: (row: Cohort) => monthName(row.month) },
                  ...Array.from({ length: COHORT_MONTHS + 1 }, (_, after) => ({
                    id: `m${after}`,
                    header: after === 0 ? t('start') : t('after', { months: after }),
                    numeric: true,
                    cell: (row: Cohort) => {
                      const value = row.kept[after];
                      return value === null || value === undefined ? null : t('percent', { value });
                    },
                  })),
                ]}
                rows={rows}
                getRowId={(row) => row.month}
                emptyMessage={missing}
              />
              {oldest && (
                <p className="text-meta text-text-2">
                  {t(who === 'plus' ? 'readPlus' : 'readCompanies', {
                    month: monthName(oldest.month),
                    percent: oldest.kept[reached] as number,
                    months: reached,
                  })}
                </p>
              )}
            </>
          ) : (
            <Unavailable label={missing} />
          )}
        </Section>
        <Section title={t('why')}>
          <p className="flex flex-wrap items-center gap-x-3 text-meta text-text-2">
            {t('whyAbout')}
            {view.leaving && observed}
          </p>
          {view.leaving ? (
            <Hbar
              max={100}
              unavailableLabel={missing}
              rows={view.leaving.map((share) => ({
                label: t(`reasons.${share.reason}`),
                value: share.percent,
                text: t('percent', { value: share.percent }),
              }))}
            />
          ) : (
            <Unavailable label={missing} />
          )}
          {view.leaving?.[0]?.reason === 'found_job' && (
            <p className="text-body text-text">{t('foundJob', { percent: view.leaving[0].percent })}</p>
          )}
          <p className="text-meta text-text-2">{t('noCompanyReason')}</p>
        </Section>
      </div>

      <Section title={t('doing')}>
        <p className="flex flex-wrap items-center gap-x-3 text-meta text-text-2">
          {anyUse ? t('rule') : t('noUse')}
          {view.companies.length > 0 && observed}
        </p>
        <p className="text-meta text-text-2">{t('noPayments')}</p>
        <DataTable
          caption={t('doing')}
          columns={columns}
          rows={view.companies.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)}
          getRowId={(row) => row.id}
          emptyMessage={missing}
          footer={
            pages > 1 && (
              <Pager
                page={page}
                pages={pages}
                onPage={setPage}
                label={tp('label')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page: page + 1, pages })}
              />
            )
          }
        />
      </Section>

      <Section title={t('feel')}>
        <Unavailable label={missing} why={t('noSurvey')} />
      </Section>
    </>
  );
}
