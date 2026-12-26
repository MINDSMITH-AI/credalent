'use client';

// My business (A-Biz.dc.html, AIV-P2-223). Deviations:
// - No sparkline or icon tile on the five figures: the shared kit has no sparkline, and a local copy is not allowed.
// - The headline says only what the records show (sales against last month, profit or loss); late payers and support
//   reasons have no record.
// - "Happy with support" is the share of ratings that are fine or great, not a mark out of 5: people rate in words.
// - "Talk to these 4" follows one rule, written under its title; it never guesses why. Its button opens the workspace.
// - "Candidates who saw Plus" is not recorded. "Cost for one request" is the month's typed support cost over its
//   requests, so only an Owner sees it.
// - "Change the goals" opens What if, where goals are set; only an Owner sees it.
// - "Whole year" is the last 12 months, fewer when sales started later; only the five figures follow the switch, as drawn.
import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Hbar, Kpi, LineChart, Note, SegmentedControl, StatusBadge } from '@credalent/ui';
import Link from 'next/link';
import { type BusinessHomeView, type Period } from '../domain/businessHome.ts';
import { short } from '../domain/sales.ts';
import type { BusinessPage } from '../domain/shown.ts';
import { Buys, Funnel, Support, Talk } from './BusinessCards.tsx';
import { Meta, More, Section, useHref } from './BusinessSection.tsx';
import { aed, Basis, ChangeChart, useMonthName } from './SalesParts.tsx';

const signed = (value: number, show: (n: number) => string = String) => (value > 0 ? `+${show(value)}` : show(value));

type Props = {
  view: BusinessHomeView;
  period: Period;
  onPeriod: (period: Period) => void;
  picked: string;
  onPick: (month: string) => void;
  /** Whether links keep "Real numbers only". */
  real: boolean;
  /** Whether this role may open a workspace's page. */
  canOpen: boolean;
};

export function BusinessHome(props: Props) {
  const { view, period, onPeriod, real } = props;
  const t = useTranslations('ops.business.home');
  const name = useMonthName();
  const href = useHref(real);
  const month = name(view.month);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-body text-text-2">{t(view.money ? 'periodOwner' : 'period', { month })}</p>
        <div className="flex flex-wrap items-end gap-3">
          <SegmentedControl
            legend={t('switch.label')}
            options={[
              { value: 'month', label: month },
              { value: 'year', label: t('switch.year') },
            ]}
            value={period}
            onValueChange={(value) => onPeriod(value as Period)}
          />
          <Link href={href('report')} className={buttonClassName()}>
            {t('report')}
          </Link>
        </div>
      </div>
      <Headline view={view} />
      <Figures {...props} />
      <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
        <SalesAndCosts {...props} />
        <Goals {...props} />
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Section title={t('why.title')}>
          {view.movement ? (
            <>
              <Meta>
                <span>{t('why.meta', { month })}</span>
              </Meta>
              <ChangeChart movement={view.movement} label={t('why.title')} />
            </>
          ) : (
            <Basis kind="not-available" />
          )}
          <More href={href('sales')}>{t('why.all')}</More>
        </Section>
        <Talk view={view} canOpen={props.canOpen} />
      </div>
      <div className="grid items-start gap-5 md:grid-cols-3">
        <Buys view={view} />
        <Funnel view={view} real={real} />
        <Support view={view} real={real} />
      </div>
    </div>
  );
}

function Headline({ view }: { view: BusinessHomeView }) {
  const t = useTranslations('ops.business.home.headline');
  const name = useMonthName();
  const sales = view.kpis.month.sales;
  if (!sales || sales.percent === null) return null;
  const month = name(view.month);
  const before = name(view.previousMonth);
  const trend = sales.percent > 0 ? 'up' : sales.percent < 0 ? 'down' : 'same';
  const profit = view.kpis.month.profit;
  return (
    <Note tone={trend === 'down' ? 'warn' : 'ok'} lead={t(trend, { percent: Math.abs(sales.percent), before })}>
      {t('unfinished', { month })}
      {profit && ` ${t(profit.value < 0 ? 'loss' : 'profit', { amount: aed(Math.abs(profit.value)) })}`}
    </Note>
  );
}

function Figures({ view, period, real }: Props) {
  const t = useTranslations('ops.business.home.kpi');
  const tb = useTranslations('ops.business');
  const name = useMonthName();
  const href = useHref(real);
  const month = name(view.month);
  const before = name(view.previousMonth);
  const first = view.firstMonth ? name(view.firstMonth) : month;
  const basis = { basis: 'observed', basisLabel: tb('observed'), notAvailableLabel: tb('notAvailable') } as const;
  const go = (page: BusinessPage, label: string) => (
    <Link href={href(page)} className="inline-flex min-h-11 items-center font-bold text-action-text underline">
      {label}
    </Link>
  );
  const year = period === 'year';
  const { month: m, year: y } = view.kpis;
  const count = view.monthCount;

  const sales = year
    ? y.sales && { value: short(y.sales.value), unit: 'AED', detail: t('added', { count, month }) }
    : m.sales && {
        value: short(m.sales.value),
        unit: 'AED',
        detail:
          m.sales.diff === null
            ? t('first', { month })
            : m.sales.percent === null
              ? t('profitChange', { amount: signed(m.sales.diff, aed), before, month })
              : t('salesChange', { amount: signed(m.sales.diff, aed), percent: m.sales.percent, before, month }),
      };
  const profit = year
    ? y.profit && {
        value: short(y.profit.value),
        unit: 'AED',
        detail: t('profitMonths', { count: y.profit.months, month }),
      }
    : m.profit && {
        value: short(m.profit.value),
        unit: 'AED',
        detail:
          m.profit.diff === null
            ? t('soFar', { month })
            : t('profitChange', { amount: signed(m.profit.diff, aed), before, month }),
      };
  const customers = year
    ? y.customers && {
        value: String(y.customers.value),
        detail: t('since', { diff: signed(y.customers.diff), first, count }),
      }
    : m.customers && {
        value: String(m.customers.value),
        detail: t(m.customers.diff === null ? 'customersFirst' : 'customersDetail', {
          companies: m.customers.companies,
          plus: m.customers.plus,
          diff: signed(m.customers.diff ?? 0),
          before,
          month,
        }),
      };
  const kept = year
    ? y.kept && { value: String(y.kept.value), detail: t('keptAverage', { count: y.kept.months }) }
    : m.kept && {
        value: String(m.kept.value),
        detail: m.kept.diff === null ? t('keptDetail') : t('keptChange', { diff: signed(m.kept.diff), before, month }),
      };
  const happy = year
    ? y.happy && { value: t('percent', { value: y.happy.percent }), detail: t('rated', { count: y.happy.rated }) }
    : m.happy && {
        value: t('percent', { value: m.happy.percent }),
        detail:
          m.happy.diff === null
            ? t('rated', { count: m.happy.rated })
            : t('ratedChange', { count: m.happy.rated, diff: signed(m.happy.diff), before, month }),
      };

  return (
    <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-5">
      <Kpi
        {...basis}
        label={t('sales')}
        value={sales?.value ?? null}
        unit={sales?.unit}
        detail={sales?.detail}
        action={go('sales', t('openSales'))}
      />
      {view.money && (
        <Kpi
          {...basis}
          label={t('profit')}
          value={profit?.value ?? null}
          unit={profit?.unit}
          detail={profit?.detail}
          action={go('profit', t('openProfit'))}
        />
      )}
      <Kpi
        {...basis}
        label={t('customers')}
        value={customers?.value ?? null}
        detail={customers?.detail}
        action={go('customers', t('openCustomers'))}
      />
      <Kpi
        {...basis}
        label={t('kept')}
        value={kept?.value ?? null}
        unit={t('of100')}
        detail={kept?.detail}
        action={go('customers', t('openKept'))}
      />
      <Kpi
        {...basis}
        label={t('happy')}
        value={happy?.value ?? null}
        detail={happy?.detail}
        action={go('support', t('openSupport'))}
      />
    </div>
  );
}

function SalesAndCosts({ view, picked, onPick }: Props) {
  const t = useTranslations('ops.business.home.chart');
  const tb = useTranslations('ops.business');
  const name = useMonthName();
  const { months, sales, costs } = view.chart;
  const title = t(costs ? 'title' : 'salesOnly');
  const at = Math.max(0, months.includes(picked) ? months.indexOf(picked) : months.length - 1);
  const cost = costs?.[at];
  return (
    <Section title={title}>
      {months.length ? (
        <>
          <Meta>
            <span aria-live="polite">
              {t(costs ? 'picked' : 'pickedSales', {
                month: name(months[at] as string),
                sales: aed(sales[at] as number),
                costs: typeof cost === 'number' ? aed(cost) : t('noCosts'),
              })}
              {months[at] === view.month && ` ${t('running')}`}
            </span>
          </Meta>
          <LineChart
            label={title}
            periods={months.map((key) => ({ key, label: name(key, 'short') }))}
            series={[
              { name: t('sales'), tone: 'action', values: sales },
              ...(costs ? [{ name: t('costs'), tone: 'neutral' as const, values: costs }] : []),
            ]}
            format={short}
            missing={tb('notAvailable')}
            selected={months[at] as string}
            onSelect={onPick}
            numbersLabel={t('numbers')}
          />
        </>
      ) : (
        <Basis kind="not-available" />
      )}
    </Section>
  );
}

function Goals({ view, real }: Props) {
  const t = useTranslations('ops.business.home.goals');
  const tb = useTranslations('ops.business');
  const name = useMonthName();
  const href = useHref(real);
  const month = name(view.month);
  const figured = view.goals?.filter((g) => g.actual !== null) ?? [];
  return (
    <Section title={t('title', { month })}>
      {view.goals ? (
        <>
          <Meta>
            <span>
              {t('reached', { reached: figured.filter((g) => g.gap === 0).length, of: view.goals.length, month })}
            </span>
          </Meta>
          <ul className="flex flex-col gap-3">
            {view.goals.map(({ key, actual, target, gap }) => {
              const money = key === 'sales' || key === 'profit';
              const show = (n: number) => (money ? aed(n) : String(n));
              // A full bar is the goal; a loss or a goal of nothing still draws.
              const max = Math.max(1, target, key === 'lost' ? (actual ?? 0) : 0);
              const value = Math.min(max, Math.max(0, actual ?? 0));
              return (
                <li key={key} className="flex flex-col gap-1.5 border-t border-border pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b>{t(key)}</b>
                    {actual === null || gap === null ? (
                      <Basis kind="not-available" />
                    ) : (
                      <StatusBadge
                        status={gap === 0 ? 'supported' : 'needsValidation'}
                        label={gap === 0 ? t('met') : t(key === 'lost' ? 'over' : 'short', { gap: show(gap) })}
                      />
                    )}
                  </div>
                  {actual !== null && (
                    <>
                      <Hbar
                        rows={[
                          {
                            label: t(key === 'lost' ? 'atMost' : 'of', { actual: show(actual), target: show(target) }),
                            value,
                            text: '',
                          },
                        ]}
                        max={max}
                        unavailableLabel={tb('notAvailable')}
                      />
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <Basis kind="not-available" />
      )}
      {view.money && <More href={href('whatIf')}>{t('change')}</More>}
    </Section>
  );
}
