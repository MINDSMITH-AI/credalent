'use client';

import type { Messages } from '@credalent/i18n';
import { emptyValue, useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  Card,
  DataTable,
  IconButton,
  Kpi,
  Pager,
  PeriodBars,
  StatusBadge,
  ValueBasis,
  type DataTableColumn,
} from '@credalent/ui';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { QualityView, RankingFigures, RankingView, Rate, VersionRow, WorkspaceRow } from '../domain/quality.ts';
import { useReleaseDay } from './ModelChangeLog.tsx';

// AIV-P1-127 and AIV-P5-024: "Scoring quality" at /ops/quality, from the AQuality artboard
// (docs/01-design/artboards/AQuality.dc.html): the title, the four stat tiles, the six-month agreement chart, the alert
// lines and the "By workspace" table. Deviations, each with its reason:
// - "Authorship disputes" (tile and column) reads "Not yet available": there is no dispute flow;
// - "Scoring model" is the evidence mapping prompt version from @credalent/ai, and "released" comes from the model change
//   log, not from the artboard's "2026.11";
// - "By workspace" keeps the AI quality signals of AIV-P1-127 behind each row's arrow, and has no "Offer a rubric
//   review" (AIV-P5-025);
// - no "Fairness gap above" line or "Fairness checks" (AIV-P5-066) and no "Where recruiters disagree most" (ADR-012
//   point 7: competency names and reasons are rubric content); the assistant panel is the console's, not this page's;
// - the model change log is its own card below (AIV-P5-073);
// - an "AI quality signals" section (three tiles and "By prompt version"), which the artboard does not draw
//   (AIV-P1-127); a figure from under 5 signals, views or decisions reads "Too few to show";
// - a "Ranking this month" heading above the four tiles, and under "Alert lines" a "Change alert lines" button and a
//   line saying the dispute line is not checked, none of which the artboard draws;
// - the lead under the first heading and the "By workspace" intro say what is counted; the artboard's mention fairness.

const PAGE = 10;

type Props = {
  view: QualityView;
  ranking: RankingView;
  /** The scoring prompt version, and the day the model change log says it was released. */
  model: { prompt: string; releasedOn: string | null };
  /** The alert lines card with its change control. */
  alertLines: ReactNode;
};

export function QualityReport({ view, ranking, model, alertLines }: Props) {
  const t = useTranslations('ops.quality');
  const day = useReleaseDay();
  const shown = (rate: Rate) =>
    // "Too few to show" is a figure withheld, not a missing one: it reads in words, and "Not yet available" stays for none.
    rate.kind === 'percent' ? t('percent', { value: rate.value }) : rate.kind === 'few' ? t('tooFew') : null;
  const tile = (label: string, detail: string, value: string | null) => (
    <Kpi
      label={label}
      value={value}
      basis="observed"
      basisLabel={t('observed')}
      notAvailableLabel={t('notAvailable')}
      detail={detail}
    />
  );
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="quality-ranking" className="flex flex-col gap-3">
        <h2 id="quality-ranking" className="font-display text-section text-text">
          {t('ranking.title')}
        </h2>
        <p className="max-w-[72ch] text-body text-text-2">{t('ranking.lead')}</p>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {tile(t('ranking.agreement'), t('ranking.agreementDetail'), shown(ranking.agreement))}
          {tile(t('ranking.overridden'), t('ranking.overriddenDetail'), shown(ranking.overridden))}
          {tile(t('ranking.disputes'), t('ranking.disputesDetail'), null)}
          {tile(
            t('ranking.model'),
            model.releasedOn
              ? t('ranking.released', { prompt: model.prompt, date: day(model.releasedOn) })
              : t('ranking.releaseUnknown', { prompt: model.prompt }),
            // The number alone: the whole prompt id is one long word, wider than the tile.
            t('ranking.modelValue', { version: model.prompt.split('@')[1] ?? model.prompt }),
          )}
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Agreement months={ranking.months} />
        {alertLines}
      </div>
      <section aria-labelledby="quality-workspaces" className="flex flex-col gap-3">
        <h2 id="quality-workspaces" className="font-display text-section text-text">
          {t('workspaces.title')}
        </h2>
        <p className="max-w-[72ch] text-body text-text-2">{t('workspaces.intro')}</p>
        <Workspaces rows={view.workspaces} ranking={ranking.byWorkspace} />
      </section>
      <section aria-labelledby="quality-tiles" className="flex flex-col gap-3">
        <h2 id="quality-tiles" className="font-display text-section text-text">
          {t('tiles')}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {tile(t('helpful'), t('helpfulDetail'), shown(view.helpful))}
          {tile(t('corrected'), t('correctedDetail'), shown(view.corrected))}
          {tile(t('confirming'), t('confirmingDetail'), shown(view.confirming))}
        </div>
      </section>
      <section aria-labelledby="quality-versions" className="flex flex-col gap-3">
        <h2 id="quality-versions" className="font-display text-section text-text">
          {t('versions.title')}
        </h2>
        <Versions rows={view.versions} />
      </section>
    </div>
  );
}

/** Six months of agreement, with the same figures as one sentence for a screen reader (AIV-P5-024). */
function Agreement({ months }: { months: RankingView['months'] }) {
  const t = useTranslations('ops.quality');
  const format = useFormatter();
  const name = (month: string, style: 'long' | 'short') =>
    format.dateTime(new Date(`${month}-15T00:00:00Z`), { month: style, timeZone: 'UTC' });
  const say = (rate: Rate) =>
    rate.kind === 'percent'
      ? t('percent', { value: rate.value })
      : rate.kind === 'few'
        ? t('tooFew')
        : t('notAvailable');
  return (
    <section aria-labelledby="quality-agreement">
      <Card className="flex flex-col gap-3">
        <h2 id="quality-agreement" className="font-display text-section text-text">
          {t('chart.title')}
        </h2>
        <p className="text-meta text-text-2">{t('chart.intro')}</p>
        <ValueBasis basis="observed" label={t('observed')} />
        <PeriodBars
          label={t('chart.label', {
            months: format.list(
              months.map((m) => t('chart.entry', { month: name(m.month, 'long'), value: say(m.agreement) })),
              { type: 'unit' },
            ),
          })}
          bars={months.map((m) => ({
            key: m.month,
            label: name(m.month, 'short'),
            value: m.agreement.kind === 'percent' ? m.agreement.value : null,
            missing: say(m.agreement),
          }))}
          format={(value) => t('percent', { value })}
          missing={t('notAvailable')}
        />
      </Card>
    </section>
  );
}

/** A rate cell: the percent (its basis is in the column header), or the words for too few or none. */
function RateCell({ rate }: { rate: Rate }) {
  const t = useTranslations('ops.quality');
  if (rate.kind === 'none') return <ValueBasis basis="not-available" label={t('notAvailable')} />;
  if (rate.kind === 'few') return <TooFew />;
  return <span className="tabular-nums">{t('percent', { value: rate.value })}</span>;
}

/** The rest of a row that says "Too few to show" once: nothing is shown here, and nothing is missing. */
const Withheld = () => <span aria-hidden="true">{emptyValue}</span>;

function TooFew() {
  const t = useTranslations('ops.quality');
  return <span className="text-text-2">{t('tooFew')}</span>;
}

function VersionCell({ row }: { row: VersionRow }) {
  const t = useTranslations('ops.quality.versions');
  return <span className="font-mono text-meta">{row.templateVersion ?? t('noModel')}</span>;
}

function DeploymentCell({ row }: { row: VersionRow }) {
  const t = useTranslations('ops.quality.versions');
  return row.deployment ?? t('noDeployment');
}

function ReasonsCell({ row }: { row: VersionRow }) {
  const t = useTranslations('ops.quality');
  const tReason = useTranslations('aiFeedback.reasons');
  if (row.total === null) return <TooFew />;
  if (row.reasons.length === 0) return t('noReasons');
  return (
    <ul className="flex flex-col gap-1">
      {row.reasons.map(({ code, count }) => (
        <li key={code} className="tabular-nums">
          {t('reasonCount', { reason: tReason(code), count })}
        </li>
      ))}
    </ul>
  );
}

type VersionColumn = keyof Messages['ops']['quality']['versions']['columns'];
// Module-level cell renderers (stable across renders); the component adds the translated headers.
const versionCells: (Omit<DataTableColumn<VersionRow>, 'header' | 'basis'> & { id: VersionColumn; observed?: true })[] =
  [
    { id: 'version', nowrap: true, cell: (row) => <VersionCell row={row} /> },
    { id: 'deployment', nowrap: true, cell: (row) => <DeploymentCell row={row} /> },
    { id: 'count', numeric: true, nowrap: true, cell: (row) => (row.total === null ? <TooFew /> : row.total) },
    {
      id: 'helpful',
      nowrap: true,
      observed: true,
      cell: (row) => (row.total === null ? <Withheld /> : <RateCell rate={row.helpful} />),
    },
    {
      id: 'notHelpful',
      nowrap: true,
      observed: true,
      cell: (row) => (row.total === null ? <Withheld /> : <RateCell rate={row.notHelpful} />),
    },
    {
      id: 'corrected',
      nowrap: true,
      observed: true,
      cell: (row) => (row.total === null ? <Withheld /> : <RateCell rate={row.corrected} />),
    },
    { id: 'reasons', cell: (row) => (row.total === null ? <Withheld /> : <ReasonsCell row={row} />) },
  ];

function Versions({ rows }: { rows: VersionRow[] }) {
  const t = useTranslations('ops.quality.versions');
  const tq = useTranslations('ops.quality');
  const tc = useTranslations('tableCards');
  return (
    <DataTable
      caption={t('caption')}
      columns={versionCells.map(({ observed, ...column }) => ({
        ...column,
        header: t(`columns.${column.id}`),
        ...(observed && { basis: { kind: 'observed' as const, label: tq('observed') } }),
      }))}
      stackBelow={{
        title: 'version',
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      rows={rows}
      getRowId={(row) => row.key}
      emptyMessage={t('empty')}
    />
  );
}

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1">
    <dt className="text-meta text-text-2">{label}</dt>
    <dd className="tabular-nums">{children}</dd>
  </div>
);

// A small workspace's details show "Too few to show" once, in their signals line, never a number.
function Signals({ row }: { row: WorkspaceRow }) {
  const t = useTranslations('ops.quality.workspaces.columns');
  const tq = useTranslations('ops.quality');
  return (
    <div className="flex flex-col gap-2">
      <ValueBasis basis="observed" label={tq('observed')} />
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {/* The row truncates a long name, and a title alone is out of reach by keyboard and touch. */}
        <Line label={t('workspace')}>{row.name}</Line>
        <Line label={t('signals')}>{row.few ? <TooFew /> : row.signals}</Line>
        <Line label={t('helpful')}>{row.few ? <Withheld /> : <RateCell rate={row.helpful} />}</Line>
        <Line label={t('corrected')}>{row.few ? <Withheld /> : <RateCell rate={row.corrected} />}</Line>
        <Line label={t('confirming')}>{row.few ? <Withheld /> : <RateCell rate={row.confirming} />}</Line>
      </dl>
    </div>
  );
}

type Row = WorkspaceRow & { ranking: RankingFigures | undefined };

function ChangeCell({ change }: { change: RankingFigures['change'] }) {
  const t = useTranslations('ops.quality');
  if (change.kind === 'few') return <TooFew />;
  if (change.kind === 'none') return <ValueBasis basis="not-available" label={t('notAvailable')} />;
  if (change.value === 0) return t('workspaces.same');
  return t(change.value > 0 ? 'workspaces.up' : 'workspaces.down', { points: Math.abs(change.value) });
}

// Status is always an icon and a word; a figure that is not shown never reads as normal or below.
function StatusCell({ status }: { status: RankingFigures['status'] }) {
  const t = useTranslations('ops.quality');
  if (status === 'few') return <TooFew />;
  if (status === 'none') return <ValueBasis basis="not-available" label={t('notAvailable')} />;
  return (
    <StatusBadge
      status={status === 'below' ? 'needsValidation' : 'supported'}
      label={t(status === 'below' ? 'workspaces.below' : 'workspaces.normal')}
    />
  );
}

function DisputesCell() {
  const t = useTranslations('ops.quality');
  return <ValueBasis basis="not-available" label={t('notAvailable')} />;
}

type WorkspaceColumn = Exclude<
  keyof Messages['ops']['quality']['workspaces']['columns'],
  'signals' | 'helpful' | 'corrected' | 'confirming' | 'details'
>;
const workspaceCells: (Omit<DataTableColumn<Row>, 'header' | 'basis'> & { id: WorkspaceColumn; observed?: true })[] = [
  {
    id: 'workspace',
    // One line a row beside the sidebar, as the console's lists are; the full name is the title.
    cell: (row) => (
      <span title={row.name} className="block md:max-w-36 md:truncate 2xl:max-w-60">
        {row.name}
      </span>
    ),
  },
  {
    id: 'agreement',
    observed: true,
    nowrap: true,
    cell: (row) => row.ranking && <RateCell rate={row.ranking.agreement} />,
  },
  {
    id: 'overridden',
    observed: true,
    nowrap: true,
    cell: (row) => row.ranking && <RateCell rate={row.ranking.overridden} />,
  },
  { id: 'disputes', nowrap: true, cell: () => <DisputesCell /> },
  {
    id: 'change',
    observed: true,
    nowrap: true,
    cell: (row) => row.ranking && <ChangeCell change={row.ranking.change} />,
  },
  { id: 'status', nowrap: true, cell: (row) => row.ranking && <StatusCell status={row.ranking.status} /> },
];

/** The arrow that opens a row's AI quality signals. */
const detailsColumn = (
  header: string,
  label: (open: boolean) => string,
  name: (label: string, workspace: string) => string,
  openId: string | null,
  onToggle: (id: string) => void,
): DataTableColumn<Row> => ({
  id: 'details',
  header,
  actions: true,
  cell: (row) => {
    const open = row.id === openId;
    const Icon = open ? ChevronDown : ChevronRight;
    return (
      <IconButton
        variant="ghost"
        label={label(open)}
        aria-label={name(label(open), row.name)}
        aria-expanded={open}
        icon={<Icon aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
        onClick={() => onToggle(row.id)}
      />
    );
  },
});

function Workspaces({ rows, ranking }: { rows: WorkspaceRow[]; ranking: RankingView['byWorkspace'] }) {
  const t = useTranslations('ops.quality.workspaces');
  const tq = useTranslations('ops.quality');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const [openId, setOpenId] = useState<string | null>(null);
  const [wanted, setPage] = useState(0);
  const pages = Math.ceil(rows.length / PAGE);
  // Fewer rows after a re-read: stay on a page that exists.
  const page = Math.max(0, Math.min(wanted, pages - 1));
  const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
  const details = detailsColumn(
    t('columns.details'),
    (open) => t(open ? 'hideDetails' : 'showDetails'),
    (label, workspace) => t('detailsOf', { label, workspace }),
    openId,
    (id) => setOpenId((was) => (was === id ? null : id)),
  );
  return (
    <DataTable
      caption={t('caption')}
      columns={[
        ...workspaceCells.map(({ observed, ...column }) => ({
          ...column,
          header: t(`columns.${column.id}`),
          ...(observed && { basis: { kind: 'observed' as const, label: tq('observed') } }),
        })),
        details,
      ]}
      renderDetails={(row) => row.id === openId && <Signals row={row} />}
      stackBelow={{
        title: 'workspace',
        action: 'details',
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      rows={shown.map((row) => ({ ...row, ranking: ranking[row.id] }))}
      footer={
        pages > 1 && (
          <Pager
            page={page}
            pages={pages}
            onPage={setPage}
            summary={tp('summary', { from: page * PAGE + 1, to: page * PAGE + shown.length, total: rows.length })}
            // Its own name: the eval table below has a pager too (axe landmark-unique).
            label={t('pagerLabel')}
            previousLabel={tp('previous')}
            nextLabel={tp('next')}
            status={tp('status', { page: page + 1, pages })}
          />
        )
      }
      getRowId={(row) => row.id}
      emptyMessage={t('empty')}
    />
  );
}
