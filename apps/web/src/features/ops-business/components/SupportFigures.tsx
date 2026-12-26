'use client';

// "Support" in the business section (A-BizSupport.dc.html). Deviations:
// - the frame says what is example data, so the artboard's note is not drawn;
// - times are support hours (Monday to Friday, 09:00 to 18:00 Gulf time), and "On time" has its own tile;
// - "Happy with the answer, of 5" is "Rated great", with how many rated as poor, fine and great: a rating is a word;
// - no "aim: 70%": no aim is recorded;
// - "Requests for each 100 customers" counts companies only, and says so in place of the artboard's verdict;
// - "What they ask about" is "Not yet available": subjects are not kept with the figures; no "Fix the emails" advice;
// - "Who asks" is by the company's plan today; candidates are one row, as Plus members cannot be told apart;
// - "What support costs" is the Owner's alone (not in the pilot); "Answered without a person" is not recorded;
//   "Waiting over 2 days" is in the first tile, for everyone;
// - "Does support keep customers?" compares companies that asked with those that did not: how fast a request was
//   solved is not split out, and it needs a stated number in each group.
import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Avatar,
  buttonClassName,
  Card,
  DataTable,
  Kpi,
  LineChart,
  NotAvailable,
  ValueBasis,
  type DataTableColumn,
} from '@credalent/ui';
import Link from 'next/link';
import { MIN_COMPARED, type SupportFiguresView } from '../domain/supportFigures.ts';

type WhoRow = SupportFiguresView['whoAsks'][number];
type TeamRow = SupportFiguresView['team'][number];
type Ratings = SupportFiguresView['ratings'];

const money = (amountMinor: number) => formatMoney({ amountMinor, currency: 'AED' }, defaultLocale);
const share = (met: number, of: number) => Math.round((met / of) * 100);

function NoFigure() {
  const t = useTranslations('ops.business');
  return <NotAvailable label={t('notAvailable')} />;
}
function Duration({ minutes }: { minutes: number | null }) {
  const t = useTranslations('ops.business.support');
  if (minutes === null) return <NoFigure />;
  return minutes < 60
    ? t('minutes', { minutes })
    : t('hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}
function OnTime({ onTime }: { onTime: SupportFiguresView['onTime'] }) {
  const t = useTranslations('ops.business.support');
  return onTime ? t('percent', { value: share(onTime.met, onTime.of) }) : <NoFigure />;
}
function Who({ row }: { row: WhoRow }) {
  const t = useTranslations('ops.business.support.who');
  return <b>{row.plan === null ? t(row.kind as 'trial' | 'none' | 'candidate') : t('plan', { plan: row.plan })}</b>;
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
type Cell<Row> = Omit<DataTableColumn<Row>, 'header' | 'basis'> & { id: string; observed?: true };
const ratingCell = (word: 'poor' | 'fine' | 'great') => ({
  id: word,
  observed: true as const,
  numeric: true,
  cell: (row: { ratings: Ratings }) => (row.ratings ? row.ratings[word] : <NoFigure />),
});
const ratingCells = [ratingCell('poor'), ratingCell('fine'), ratingCell('great')];
const whoCells: Cell<WhoRow>[] = [
  { id: 'who', cell: (row) => <Who row={row} /> },
  { id: 'requests', observed: true, numeric: true, cell: (row) => row.requests },
  { id: 'first', observed: true, numeric: true, cell: (row) => <Duration minutes={row.answerMinutes} /> },
  { id: 'onTime', observed: true, numeric: true, cell: (row) => <OnTime onTime={row.onTime} /> },
  ...ratingCells,
];
const teamCells: Cell<TeamRow>[] = [
  {
    id: 'name',
    cell: (row) => (
      <span className="flex items-center gap-2">
        <Avatar name={row.name} />
        <b>{row.name}</b>
      </span>
    ),
  },
  { id: 'solved', observed: true, numeric: true, cell: (row) => row.solved },
  ...ratingCells,
];

export function SupportFigures({ view, mayOpenList = false }: { view: SupportFiguresView; mayOpenList?: boolean }) {
  const t = useTranslations('ops.business.support');
  const ts = useTranslations('ops.business');
  const tc = useTranslations('tableCards');
  const format = useFormatter();
  const monthName = (month: string, style: 'long' | 'short' = 'long') =>
    format.dateTime(new Date(`${month}-01T00:00:00Z`), { month: style });
  // Only for text inside a tile, which takes words, not components.
  const duration = (minutes: number) =>
    minutes < 60 ? t('minutes', { minutes }) : t('hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  const percent = (met: number, of: number) => t('percent', { value: share(met, of) });
  const basis = { basis: 'observed' as const, basisLabel: ts('observed'), notAvailableLabel: ts('notAvailable') };
  const stack = (title: string) => ({
    title,
    sortLabel: tc('sortLabel'),
    ascendingLabel: tc('ascending'),
    descendingLabel: tc('descending'),
  });
  const faster =
    view.answerMinutes !== null && view.before.answerMinutes !== null
      ? view.before.answerMinutes - view.answerMinutes
      : null;

  const headers = {
    who: t('who.column'),
    requests: t('who.requests'),
    first: t('first'),
    onTime: t('onTime'),
    name: t('team.name'),
    solved: t('team.solved'),
    poor: t('rating.poor'),
    fine: t('rating.fine'),
    great: t('rating.great'),
  };
  const columns = <Row,>(cells: Cell<Row>[]): DataTableColumn<Row>[] =>
    cells.map(({ observed, ...column }) => ({
      ...column,
      header: headers[column.id as keyof typeof headers],
      ...(observed && { basis: { kind: 'observed' as const, label: ts('observed') } }),
    }));

  const unavailable = <ValueBasis basis="not-available" label={ts('notAvailable')} />;
  const line = (label: string, detail: string, value: string | null) => (
    <div className="flex items-start justify-between gap-3 border-t border-border pt-3">
      <p className="flex flex-col">
        <b>{label}</b>
        <span className="text-meta text-text-3">{detail}</span>
      </p>
      {value === null ? unavailable : <b className="tabular-nums">{value}</b>}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      {mayOpenList && (
        <Link href="/ops/support" className={`${buttonClassName('primary')} self-start`}>
          {t('openList')}
        </Link>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi
          {...basis}
          label={t('requests', { month: monthName(view.month) })}
          value={view.total === null ? null : format.number(view.total)}
          detail={t('openNow', { open: view.open, waiting: view.waiting })}
        />
        <Kpi
          {...basis}
          label={t('first')}
          value={view.answerMinutes === null ? null : duration(view.answerMinutes)}
          detail={
            faster === null || faster === 0
              ? t('supportTime')
              : t(faster > 0 ? 'faster' : 'slower', {
                  time: duration(Math.abs(faster)),
                  month: monthName(view.before.month),
                })
          }
        />
        <Kpi
          {...basis}
          label={t('onTime')}
          value={view.onTime ? percent(view.onTime.met, view.onTime.of) : null}
          detail={view.onTime ? t('onTimeOf', view.onTime) : undefined}
        />
        <Kpi
          {...basis}
          label={t('oneReply')}
          value={view.oneReply ? percent(view.oneReply.count, view.oneReply.of) : null}
          detail={view.oneReply ? t('oneReplyOf', view.oneReply) : undefined}
        />
        <Kpi
          {...basis}
          label={t('ratedGreat')}
          value={view.ratings ? percent(view.ratings.great, view.ratings.of) : null}
          detail={view.ratings ? t('ratings', view.ratings) : undefined}
        />
      </div>
      <p className="text-meta text-text-2">{t('supportTimeRule', { zone: zoneLabel('Asia/Dubai') })}</p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card as="section" title={t('chart.title')} level={2} contentClassName="flex flex-col gap-3">
          {view.perHundred.every((m) => m.value === null) ? (
            unavailable
          ) : (
            <>
              <ValueBasis basis="observed" label={ts('observed')} />
              <LineChart
                label={t('chart.title')}
                periods={view.perHundred.map((m) => ({ key: m.month, label: monthName(m.month, 'short') }))}
                series={[{ name: t('chart.series'), tone: 'action', values: view.perHundred.map((m) => m.value) }]}
                format={(value) => format.number(value)}
                numbersLabel={t('chart.numbers')}
              />
            </>
          )}
          <p className="text-meta text-text-2">{t('chart.rule')}</p>
        </Card>
        <Card as="section" title={t('about.title')} level={2} contentClassName="flex flex-col gap-3">
          {unavailable}
          <p className="text-meta text-text-2">{t('about.why')}</p>
        </Card>
      </div>

      <section aria-labelledby="support-who" className="flex flex-col gap-3">
        <h2 id="support-who" className="font-display text-section text-text">
          {t('who.title', { month: monthName(view.month) })}
        </h2>
        <DataTable
          caption={t('who.caption')}
          columns={columns(whoCells)}
          rows={view.whoAsks}
          getRowId={(row) => row.key}
          emptyMessage={t('who.empty')}
          stackBelow={stack('who')}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {view.cost && (
          <Card as="section" title={t('cost.title')} level={2} contentClassName="flex flex-col gap-3">
            <ValueBasis basis="observed" label={ts('observed')} />
            {line(
              t('cost.one'),
              view.cost.supportMinor === null
                ? t('cost.noCost', { month: monthName(view.month) })
                : t('cost.oneDetail', { cost: money(view.cost.supportMinor), requests: view.total ?? 0 }),
              view.cost.perRequestMinor === null ? null : money(view.cost.perRequestMinor),
            )}
            {line(
              t('cost.sold'),
              t('cost.soldDetail'),
              view.cost.perHundredSoldMinor === null ? null : money(view.cost.perHundredSoldMinor),
            )}
          </Card>
        )}
        <Card as="section" title={t('keep.title')} level={2} contentClassName="flex flex-col gap-3">
          {view.retention ? (
            <>
              <ValueBasis basis="observed" label={ts('observed')} />
              {Object.entries(view.retention).map(([key, { stayed, of }]) => {
                return (
                  <p key={key} className="flex flex-wrap justify-between gap-3 border-t border-border pt-3">
                    <b>{t(`keep.${key as 'asked' | 'never'}`)}</b>
                    <span className="tabular-nums">{t('keep.stay', { percent: percent(stayed, of), stayed, of })}</span>
                  </p>
                );
              })}
            </>
          ) : (
            unavailable
          )}
          <p className="text-meta text-text-2">{t('keep.rule', { min: MIN_COMPARED })}</p>
        </Card>
      </div>

      <section aria-labelledby="support-team" className="flex flex-col gap-3">
        <h2 id="support-team" className="font-display text-section text-text">
          {t('team.title', { month: monthName(view.month) })}
        </h2>
        {/* shortcut: every team member on one page; page it if more than 10 people ever answer support. */}
        <DataTable
          caption={t('team.caption')}
          columns={columns(teamCells)}
          rows={view.team}
          getRowId={(row) => row.id}
          emptyMessage={t('team.empty')}
          stackBelow={stack('name')}
        />
      </section>
    </div>
  );
}
