'use client';

import { emptyValue, useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  Button,
  DataTable,
  FilterTabs,
  IconButton,
  Kpi,
  Pager,
  Skeleton,
  type DataTableColumn,
  type DataTableSort,
} from '@credalent/ui';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  AI_DAYS,
  MAPPING_TASK,
  underACent,
  usd,
  type AiAddress,
  type AiPeriod,
  type Change,
  type CostTaskRow,
  type CostView,
  type CostWorkspaceRow,
  type Money,
  type QualityRow,
  type QualityView,
  type ReleasePeople,
  type ReleaseRow,
  type Tile,
} from '../domain/ai.ts';
import type { Rate } from '../domain/quality.ts';
import { FormSelect } from './FormSelect.tsx';

// AIV-P2-253: "AI quality, cost and use" at /ops/ai. There is no artboard: the owner had it built from the ticket's
// wireframe (1 Jan 2027), so every part below follows that drawing and the shared components, and the page is checked
// against an artboard when one is drawn. Deviations from the wireframe, each with its reason:
// - a task is named by its id (`evidence.mapToCompetency`), not in words: the ids are what the ledger, the prompts and
//   the logs call it, and a second list of names would drift from them;
// - "After a release" has no "Median" column: a median over workspaces cannot be worked out from each workspace's
//   median, and the people's moves never leave the assessment module; it is given per workspace behind each row;
// - a release's workspace lines show no "In play": the release read counts runs, not open applications;
// - the period and workspace are applied with a "Show" button on a plain form, as the audit log's filters are, not on
//   change;
// - "After a release" lists the mapping prompt and model only: a new prompt version of another task scores nobody
//   again, and the ledger cannot tell its release from two versions run side by side or from a rollback; said once;
// - "Wrong line numbers" is not shown: nothing counts it since the CV parsing prompt that cited lines was reverted;
// - "By workspace" has no "No action recorded" and "Spent on them": opening a profile is not recorded and an action is
//   filed under many kinds of record, so the count is said to be not yet available, once, above the table;
// - "Per hire" is not shown (the wireframe keeps it for a row detail the cost tiles do not have);
// - sections 3 to 5 are a "Still to come" list (AIV-P2-254, AIV-P2-255); the "Go to" line links the three built;
// - no chart, as the ticket says; a figure on fewer than 5 people or verdicts reads "Too few to show".

type Words = ReturnType<typeof useTranslations<'ops.ai'>>;
const PAGE = 10;
/** The column that heads a row's card on a phone, by table. */
const CARD = { task: 'task', workspace: 'workspace', day: 'day' } as const;

const Dash = ({ label }: { label: string }) => (
  <>
    <span aria-hidden="true">{emptyValue}</span>
    <span className="sr-only">{label}</span>
  </>
);

/** A rate in a cell: a whole percent, "Too few to show" in words, or an em dash read out as "Not yet available". */
function RateCell({ rate }: { rate: Rate | null }) {
  const t = useTranslations('ops.ai');
  if (rate?.kind === 'percent') return t('percent', { value: rate.value });
  return rate?.kind === 'few' ? t('tooFew') : <Dash label={t('notAvailable')} />;
}

/** An estimate in USD; a real cost under a cent says so, and never reads as free. */
const usdOf = (t: Words, micros: number) => (underACent(micros) ? t('usdUnder') : t('usd', { value: usd(micros) }));

function MoneyCell({ money }: { money: Money }) {
  const t = useTranslations('ops.ai');
  if (money.kind === 'micros') return usdOf(t, money.value);
  return money.kind === 'few' ? t('tooFew') : <Dash label={t('notAvailable')} />;
}

function useDay() {
  const format = useFormatter();
  return (day: string) =>
    format.dateTime(new Date(`${day}T00:00:00Z`), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

type Column<Row> = Omit<DataTableColumn<Row>, 'sortable'> & { sortValue?: (row: Row) => number | string };

/** The arrow that opens a row's details, naming the row and saying whether it is open. */
const arrowColumn = <Row,>(
  t: ReturnType<typeof useTranslations<'ops.ai.details'>>,
  rowId: (row: Row) => string,
  rowName: (row: Row) => string,
  openId: string | null,
  onToggle: (id: string) => void,
): DataTableColumn<Row> => ({
  id: 'details',
  header: t('column'),
  actions: true,
  cell: (row) => {
    const open = rowId(row) === openId;
    const Icon = open ? ChevronDown : ChevronRight;
    const label = t(open ? 'hide' : 'show');
    return (
      <IconButton
        variant="ghost"
        label={label}
        aria-label={t('of', { label, name: rowName(row) })}
        aria-expanded={open}
        icon={<Icon aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
        onClick={() => onToggle(rowId(row))}
      />
    );
  },
});

/** The shared table with ten rows a page, a sort on its number columns and one row open at a time behind an arrow. */
function ReportTable<Row>({
  caption,
  columns,
  rows,
  rowId,
  rowName,
  Details,
  empty,
  pagerLabel,
  cardColumn,
}: {
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowId: (row: Row) => string;
  rowName: (row: Row) => string;
  /** What a row shows behind its arrow; without it the table has no arrow. */
  Details?: (props: { row: Row }) => ReactNode;
  empty: string;
  pagerLabel: string;
  /** The column that heads a row's card on a phone. */
  cardColumn: string;
}) {
  const t = useTranslations('ops.ai.details');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const [openId, setOpenId] = useState<string | null>(null);
  const [wanted, setPage] = useState(0);
  const [sort, setSort] = useState<DataTableSort | undefined>();
  const by = sort && columns.find((column) => column.id === sort.columnId)?.sortValue;
  const sorted = by
    ? rows.toSorted((a, b) => {
        const [x, y] = [by(a), by(b)];
        const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
        return sort.direction === 'ascending' ? order : -order;
      })
    : rows;
  const pages = Math.ceil(sorted.length / PAGE);
  const page = Math.max(0, Math.min(wanted, pages - 1));
  const shown = sorted.slice(page * PAGE, (page + 1) * PAGE);
  return (
    <DataTable
      caption={caption}
      columns={[
        ...columns.map(({ sortValue, ...column }) => ({ ...column, sortable: sortValue !== undefined })),
        ...(Details
          ? [arrowColumn(t, rowId, rowName, openId, (id) => setOpenId((was) => (was === id ? null : id)))]
          : []),
      ]}
      rows={shown}
      getRowId={rowId}
      sort={sort}
      onSortChange={(next) => {
        setSort(next);
        setPage(0);
      }}
      renderDetails={(row) => Details && rowId(row) === openId && <Details row={row} />}
      stackBelow={{
        title: cardColumn,
        ...(Details && { action: 'details' }),
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      footer={
        pages > 1 && (
          <Pager
            page={page}
            pages={pages}
            onPage={setPage}
            summary={tp('summary', { from: page * PAGE + 1, to: page * PAGE + shown.length, total: sorted.length })}
            label={pagerLabel}
            previousLabel={tp('previous')}
            nextLabel={tp('next')}
            status={tp('status', { page: page + 1, pages })}
          />
        )
      }
      emptyMessage={empty}
    />
  );
}

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1">
    <dt className="text-meta text-text-2">{label}</dt>
    <dd className="tabular-nums">{children}</dd>
  </div>
);

function Section({ id, title, lead, children }: { id: string; title: string; lead: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-24 flex-col gap-3">
      <h2 id={`${id}-title`} className="font-display text-section text-text">
        {title}
      </h2>
      <p className="max-w-[72ch] text-body text-text-2">{lead}</p>
      {children}
    </section>
  );
}

/** The period and workspace pickers, the dates they mean, and the links to each section. */
export function AiFilters({
  address,
  period,
  workspaces,
}: {
  address: AiAddress;
  period: AiPeriod;
  workspaces: { id: string; name: string }[];
}) {
  const t = useTranslations('ops.ai');
  const day = useDay();
  return (
    <div className="flex flex-col gap-3">
      <form method="get" aria-label={t('filters.label')} className="flex flex-wrap items-end gap-3">
        <FormSelect
          name="days"
          label={t('filters.period')}
          value={String(address.days)}
          options={AI_DAYS.map((days) => ({ value: String(days), label: t('filters.days', { days }) }))}
        />
        <FormSelect
          name="workspace"
          label={t('filters.workspace')}
          value={address.workspaceId ?? ''}
          options={[
            { value: '', label: t('filters.all') },
            ...workspaces.map(({ id, name }) => ({ value: id, label: name })),
          ]}
        />
        <Button type="submit" variant="secondary">
          {t('filters.show')}
        </Button>
      </form>
      <p className="text-body text-text-2">
        {t('range', { from: day(period.from), to: day(period.to), days: address.days })}
      </p>
      <nav aria-label={t('goTo.label')}>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body">
          {(['quality', 'releases', 'cost'] as const).map((section) => (
            <li key={section}>
              <a className="text-brand-text underline underline-offset-2" href={`#ai-${section}`}>
                {t(`goTo.${section}`)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function useTile() {
  const t = useTranslations('ops.ai');
  const changed = (change: Change) => {
    if (change.kind === 'none') return t('change.none');
    if (change.value === 0) return t('change.same');
    return t(change.value > 0 ? 'change.up' : 'change.down', {
      points: t('points', { value: Math.abs(change.value) }),
    });
  };
  return (label: string, about: string, tile: Tile, compared: boolean) => (
    <Kpi
      label={label}
      value={
        tile.rate.kind === 'percent'
          ? t('percent', { value: tile.rate.value })
          : tile.rate.kind === 'few'
            ? t('tooFew')
            : null
      }
      basis="observed"
      basisLabel={t('observed')}
      notAvailableLabel={t('notAvailable')}
      detail={
        <>
          {tile.part !== null && tile.total !== null && `${t('ofTotal', { part: tile.part, total: tile.total })} `}
          {about}
          {compared && `. ${changed(tile.change)}`}
        </>
      }
    />
  );
}

const qualityColumns = (
  t: ReturnType<typeof useTranslations<'ops.ai.quality.table.columns'>>,
  observed: { kind: 'observed'; label: string },
): Column<QualityRow>[] => [
  { id: 'task', header: t('task'), nowrap: true, cell: (row) => <TaskCell task={row.task} /> },
  { id: 'version', header: t('version'), nowrap: true, cell: (row) => row.version },
  {
    id: 'requests',
    header: t('requests'),
    numeric: true,
    nowrap: true,
    basis: observed,
    sortValue: (row) => row.requests,
    cell: (row) => row.requests,
  },
  {
    id: 'rejected',
    header: t('rejected'),
    nowrap: true,
    basis: observed,
    sortValue: (row) => (row.rejected.kind === 'percent' ? row.rejected.value : -1),
    cell: (row) => <RateCell rate={row.rejected} />,
  },
  {
    id: 'verdicts',
    header: t('verdicts'),
    nowrap: true,
    basis: observed,
    cell: (row) => <Verdicts count={row.verdicts} />,
  },
  {
    id: 'helpful',
    header: t('helpful'),
    nowrap: true,
    basis: observed,
    cell: (row) => <RateCell rate={row.helpful} />,
  },
  {
    id: 'overridden',
    header: t('overridden'),
    nowrap: true,
    basis: observed,
    cell: (row) => <RateCell rate={row.overridden} />,
  },
];

function Verdicts({ count }: { count: QualityRow['verdicts'] }) {
  const t = useTranslations('ops.ai');
  if (count === 'few') return t('tooFew');
  return count === null ? <Dash label={t('notAvailable')} /> : count;
}

function QualityDetail({ row }: { row: QualityRow }) {
  const t = useTranslations('ops.ai.quality.detail');
  const tReason = useTranslations('aiFeedback.reasons');
  const tq = useTranslations('ops.quality');
  const { detail } = row;
  return (
    <dl className="grid gap-4 sm:grid-cols-3 xl:grid-cols-5">
      {(['rejectedSchema', 'rejectedCitation', 'secondAsks', 'contentFiltered', 'fallbacks'] as const).map(
        (counter) => (
          <Line key={counter} label={t(counter)}>
            {detail[counter]}
          </Line>
        ),
      )}
      <Line label={t('notHelpful')}>
        <RateCell rate={detail.notHelpful} />
      </Line>
      <Line label={t('corrected')}>
        <RateCell rate={detail.corrected} />
      </Line>
      <Line label={t('reasons')}>
        {detail.reasons.length === 0
          ? t('noReasons')
          : detail.reasons.map(({ code, count }) => (
              <span key={code} className="block">
                {tq('reasonCount', { reason: tReason(code), count })}
              </span>
            ))}
      </Line>
    </dl>
  );
}

/** Section 1, "Is the AI right". */
export function AiQuality({ view }: { view: QualityView }) {
  const t = useTranslations('ops.ai');
  const tq = useTranslations('ops.ai.quality');
  const tile = useTile();
  const day = useDay();
  // A column with nothing on any row is left out and said once above the table.
  const rated = view.rows.some((row) => row.verdicts !== null);
  const corrected = view.rows.some((row) => row.overridden !== null);
  const mapped = view.rows.some((row) => row.task === MAPPING_TASK);
  const columns = qualityColumns(useTranslations('ops.ai.quality.table.columns'), {
    kind: 'observed',
    label: t('observed'),
  }).filter(
    (column) =>
      (rated || (column.id !== 'verdicts' && column.id !== 'helpful')) && (corrected || column.id !== 'overridden'),
  );
  return (
    <Section id="ai-quality" title={tq('title')} lead={tq('lead')}>
      {view.countedSince && (
        <p className="text-body text-text-2">{t('countedSince', { date: day(view.countedSince) })}</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tile(tq('helpful'), tq('helpfulDetail'), view.helpful, !view.countedSince)}
        {tile(tq('overridden'), tq('overriddenDetail'), view.overridden, false)}
        {tile(tq('rejected'), tq('rejectedDetail'), view.rejected, !view.countedSince)}
        {tile(tq('moved'), tq('movedDetail'), view.moved, false)}
      </div>
      {view.rows.length > 0 && !rated && <p className="text-body text-text-2">{tq('noVerdicts')}</p>}
      {view.rows.length > 0 && !corrected && (
        // With a mapping row but no figure, the release read failed: its own section says so, and this says why the
        // column is missing. "No mapping ran" would be false.
        <p className="text-body text-text-2">{tq(mapped ? 'overridesUnavailable' : 'noOverrides')}</p>
      )}
      <ReportTable
        caption={tq('table.caption')}
        columns={columns}
        rows={view.rows}
        rowId={(row) => row.key}
        rowName={(row) => `${row.task} ${row.version}`}
        Details={QualityDetail}
        empty={tq('table.empty')}
        pagerLabel={tq('table.pager')}
        cardColumn={CARD.task}
      />
    </Section>
  );
}

type WorkspaceLine = ReleaseRow['workspaces'][number];
/** The figures that may be shown: none for a workspace under the floor. */
const linePeople = (people: ReleasePeople) => (people === 'too_few' ? null : people);

const withheld = <span aria-hidden="true">{emptyValue}</span>;

/**
 * A median or a largest move: given from 5 moves; with fewer it is withheld in words (it would be one person's move),
 * and with nobody moved there is none.
 */
function MoveCell({ value, moved }: { value: string | null; moved: number }) {
  const t = useTranslations('ops.ai');
  if (value !== null) return value;
  return moved > 0 ? t('tooFew') : <Dash label={t('notAvailable')} />;
}

/** One workspace's line of a release: under the floor it says so once and shows no count at all. */
const lineColumns = (
  t: Words,
  tc: ReturnType<typeof useTranslations<'ops.ai.releases.workspaces.columns'>>,
): Column<WorkspaceLine>[] => {
  const observed = { kind: 'observed' as const, label: t('observed') };
  const count = (of: (people: Exclude<ReleasePeople, 'too_few'>) => number) => (line: WorkspaceLine) => {
    const people = linePeople(line.people);
    return people ? of(people) : withheld;
  };
  return [
    { id: 'workspace', header: tc('workspace'), cell: (line) => line.name },
    {
      id: 'remapped',
      header: tc('remapped'),
      numeric: true,
      nowrap: true,
      basis: observed,
      cell: (line) => (line.people === 'too_few' ? t('tooFew') : line.people.remapped),
    },
    { id: 'compared', header: tc('compared'), numeric: true, basis: observed, cell: count((p) => p.compared) },
    { id: 'moved', header: tc('moved'), numeric: true, basis: observed, cell: count((p) => p.moved) },
    {
      id: 'median',
      header: tc('median'),
      nowrap: true,
      basis: observed,
      cell: (line) => {
        const people = linePeople(line.people);
        if (!people) return withheld;
        const value = people.median === null ? null : t('points', { value: people.median });
        return <MoveCell value={value} moved={people.moved} />;
      },
    },
    {
      id: 'largest',
      header: tc('largest'),
      nowrap: true,
      basis: observed,
      cell: (line) => {
        const people = linePeople(line.people);
        if (!people) return withheld;
        return <MoveCell value={people.largest && t('band', people.largest)} moved={people.moved} />;
      },
    },
  ];
};

function ReleaseDetail({ row }: { row: ReleaseRow }) {
  const t = useTranslations('ops.ai');
  const tr = useTranslations('ops.ai.releases');
  const tc = useTranslations('ops.ai.releases.workspaces.columns');
  return (
    <ReportTable
      caption={tr('workspaces.caption', { task: row.task, from: row.from, to: row.to })}
      columns={lineColumns(t, tc)}
      rows={row.workspaces}
      rowId={(line) => line.id}
      rowName={(line) => line.name}
      empty={tr('table.empty')}
      pagerLabel={tr('workspaces.pager')}
      cardColumn={CARD.workspace}
    />
  );
}

const TaskCell = ({ task }: { task: string }) => <code className="text-meta">{task}</code>;

const releaseColumns = (
  t: Words,
  tc: ReturnType<typeof useTranslations<'ops.ai.releases.table.columns'>>,
  day: (day: string) => string,
): Column<ReleaseRow>[] => {
  const observed = { kind: 'observed' as const, label: t('observed') };
  // A release no workspace may show reads "Too few to show" in every figure, never a count.
  const figure =
    (of: (people: Exclude<ReleaseRow['people'], 'too_few'>) => number) =>
    ({ people }: ReleaseRow) =>
      people === 'too_few' ? t('tooFew') : of(people);
  return [
    {
      id: 'released',
      header: tc('released'),
      nowrap: true,
      sortValue: (row) => row.releasedOn,
      cell: (row) => day(row.releasedOn),
    },
    { id: 'task', header: tc('task'), nowrap: true, cell: (row) => <TaskCell task={row.task} /> },
    { id: 'from', header: tc('from'), nowrap: true, cell: (row) => row.from },
    { id: 'to', header: tc('to'), nowrap: true, cell: (row) => row.to },
    {
      id: 'remapped',
      header: tc('remapped'),
      numeric: true,
      nowrap: true,
      basis: observed,
      cell: figure((p) => p.remapped),
    },
    {
      id: 'compared',
      header: tc('compared'),
      numeric: true,
      nowrap: true,
      basis: observed,
      cell: figure((p) => p.compared),
    },
    { id: 'moved', header: tc('moved'), numeric: true, nowrap: true, basis: observed, cell: figure((p) => p.moved) },
    {
      id: 'largest',
      header: tc('largest'),
      nowrap: true,
      basis: observed,
      cell: ({ people }) =>
        people === 'too_few' ? (
          t('tooFew')
        ) : (
          <MoveCell value={people.largest && t('band', people.largest)} moved={people.moved} />
        ),
    },
  ];
};

/** "After a release". */
export function AiReleases({ rows }: { rows: ReleaseRow[] }) {
  const t = useTranslations('ops.ai');
  const tr = useTranslations('ops.ai.releases');
  const tc = useTranslations('ops.ai.releases.table.columns');
  const day = useDay();
  return (
    <Section id="ai-releases" title={tr('title')} lead={tr('lead')}>
      <p className="max-w-[72ch] text-body text-text-2">
        {tr('medianNote')} {tr('otherTasks')}
      </p>
      <ReportTable
        caption={tr('table.caption')}
        columns={releaseColumns(t, tc, day)}
        rows={rows}
        rowId={(row) => row.key}
        rowName={(row) => `${row.task} ${row.from} ${row.to}`}
        Details={ReleaseDetail}
        empty={tr('table.empty')}
        pagerLabel={tr('table.pager')}
        cardColumn={CARD.task}
      />
    </Section>
  );
}

const dayColumns = (
  t: Words,
  tc: ReturnType<typeof useTranslations<'ops.ai.cost.byDay'>>,
  day: (day: string) => string,
  number: (value: number) => string,
): Column<CostTaskRow['days'][number]>[] => {
  const observed = { kind: 'observed' as const, label: t('observed') };
  return [
    { id: 'day', header: tc('columns.day'), nowrap: true, cell: (d) => day(d.day) },
    { id: 'requests', header: tc('columns.requests'), numeric: true, basis: observed, cell: (d) => number(d.requests) },
    {
      id: 'inputTokens',
      header: tc('columns.inputTokens'),
      numeric: true,
      basis: observed,
      cell: (d) => number(d.inputTokens),
    },
    {
      id: 'outputTokens',
      header: tc('columns.outputTokens'),
      numeric: true,
      basis: observed,
      cell: (d) => number(d.outputTokens),
    },
    {
      id: 'cost',
      header: tc('columns.cost'),
      numeric: true,
      nowrap: true,
      basis: { kind: 'projection', label: t('projection') },
      cell: (d) => usdOf(t, d.costMicros),
    },
  ];
};

function CostDays({ row }: { row: CostTaskRow }) {
  const t = useTranslations('ops.ai');
  const tc = useTranslations('ops.ai.cost.byDay');
  const day = useDay();
  const format = useFormatter();
  return (
    <ReportTable
      caption={tc('caption', { task: row.task })}
      columns={dayColumns(t, tc, day, format.number)}
      rows={row.days}
      rowId={(d) => d.day}
      rowName={(d) => d.day}
      empty={t('notAvailable')}
      pagerLabel={tc('pager')}
      cardColumn={CARD.day}
    />
  );
}

const costTaskColumns = (
  t: Words,
  tt: ReturnType<typeof useTranslations<'ops.ai.cost.byTask'>>,
  number: (value: number) => string,
): Column<CostTaskRow>[] => {
  const observed = { kind: 'observed' as const, label: t('observed') };
  const projection = { kind: 'projection' as const, label: t('projection') };
  return [
    {
      id: 'task',
      header: tt('columns.task'),
      nowrap: true,
      cell: (row) => <TaskCell task={row.task} />,
    },
    {
      id: 'requests',
      header: tt('columns.requests'),
      numeric: true,
      basis: observed,
      sortValue: (row) => row.requests,
      cell: (row) => number(row.requests),
    },
    {
      id: 'inputTokens',
      header: tt('columns.inputTokens'),
      numeric: true,
      basis: observed,
      sortValue: (row) => row.inputTokens,
      cell: (row) => number(row.inputTokens),
    },
    {
      id: 'outputTokens',
      header: tt('columns.outputTokens'),
      numeric: true,
      basis: observed,
      sortValue: (row) => row.outputTokens,
      cell: (row) => number(row.outputTokens),
    },
    {
      id: 'cached',
      header: tt('columns.cached'),
      nowrap: true,
      basis: observed,
      cell: (row) => <RateCell rate={row.cached} />,
    },
    {
      id: 'cost',
      header: tt('columns.cost'),
      numeric: true,
      nowrap: true,
      basis: projection,
      sortValue: (row) => row.costMicros,
      cell: (row) => usdOf(t, row.costMicros),
    },
  ];
};

const costWorkspaceColumns = (
  t: Words,
  tw: ReturnType<typeof useTranslations<'ops.ai.cost.byWorkspace'>>,
  number: (value: number) => string,
): Column<CostWorkspaceRow>[] => {
  const observed = { kind: 'observed' as const, label: t('observed') };
  const projection = { kind: 'projection' as const, label: t('projection') };
  return [
    { id: 'workspace', header: tw('columns.workspace'), cell: (row) => row.name },
    {
      id: 'requests',
      header: tw('columns.requests'),
      numeric: true,
      basis: observed,
      sortValue: (row) => row.requests,
      cell: (row) => number(row.requests),
    },
    {
      id: 'cost',
      header: tw('columns.cost'),
      numeric: true,
      nowrap: true,
      basis: projection,
      sortValue: (row) => row.costMicros,
      cell: (row) => usdOf(t, row.costMicros),
    },
    {
      id: 'perPerson',
      header: tw('columns.perPerson'),
      nowrap: true,
      basis: projection,
      cell: (row) => <MoneyCell money={row.perPerson} />,
    },
    {
      id: 'budgetDays',
      header: tw('columns.budgetDays'),
      numeric: true,
      basis: observed,
      sortValue: (row) => row.budgetDays,
      cell: (row) => row.budgetDays,
    },
  ];
};

/** Section 2, "What it costs": estimates from list prices, never a bill. */
export function AiCost({ view }: { view: CostView }) {
  const t = useTranslations('ops.ai');
  const tc = useTranslations('ops.ai.cost');
  const tt = useTranslations('ops.ai.cost.byTask');
  const tw = useTranslations('ops.ai.cost.byWorkspace');
  const day = useDay();
  const format = useFormatter();
  const [tab, setTab] = useState('task');
  const money = (label: string, detail: string, value: Money) => (
    <Kpi
      label={label}
      value={value.kind === 'micros' ? usdOf(t, value.value) : value.kind === 'few' ? t('tooFew') : null}
      basis="projection"
      basisLabel={t('projection')}
      notAvailableLabel={t('notAvailable')}
      detail={`${t('estimate')}: ${detail}`}
    />
  );
  const taskColumns = costTaskColumns(t, tt, format.number);
  const workspaceColumns = costWorkspaceColumns(t, tw, format.number);
  return (
    <Section id="ai-cost" title={tc('title')} lead={tc('lead')}>
      {view.countedSince && (
        <p className="text-body text-text-2">{t('countedSince', { date: day(view.countedSince) })}</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {money(
          tc('total'),
          tc('totalDetail'),
          view.costMicros === null ? { kind: 'none' } : { kind: 'micros', value: view.costMicros },
        )}
        {money(tc('perPerson'), tc('perPersonDetail'), view.perPerson)}
        {money(tc('perPack'), tc('perPackDetail'), view.perPack)}
        <Kpi
          label={tc('cached')}
          value={view.cached.kind === 'percent' ? t('percent', { value: view.cached.value }) : null}
          basis="observed"
          basisLabel={t('observed')}
          notAvailableLabel={t('notAvailable')}
          detail={tc('cachedDetail')}
        />
      </div>
      {view.partial && <p className="max-w-[72ch] text-body text-text-2">{tc('partial')}</p>}
      <FilterTabs
        label={tc('tabs.label')}
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: 'task', label: tc('tabs.task') },
          { value: 'workspace', label: tc('tabs.workspace') },
        ]}
      />
      {tab === 'task' ? (
        <ReportTable
          caption={tt('caption')}
          columns={taskColumns}
          rows={view.byTask}
          rowId={(row) => row.task}
          rowName={(row) => row.task}
          Details={CostDays}
          empty={tt('empty')}
          pagerLabel={tt('pager')}
          cardColumn={CARD.task}
        />
      ) : (
        <>
          <p className="max-w-[72ch] text-body text-text-2">{tc('notRecorded')}</p>
          <ReportTable
            caption={tw('caption')}
            columns={workspaceColumns}
            rows={view.byWorkspace}
            rowId={(row) => row.id}
            rowName={(row) => row.name}
            empty={tw('empty')}
            pagerLabel={tw('pager')}
            cardColumn={CARD.workspace}
          />
        </>
      )}
    </Section>
  );
}

/** One section that could not be read: the others stay. */
export function AiSectionError({
  section,
  onRetry,
}: {
  section: 'quality' | 'releases' | 'cost';
  onRetry: () => void;
}) {
  const t = useTranslations('ops.ai');
  const title = { quality: t('quality.title'), releases: t('releases.title'), cost: t('cost.title') }[section];
  return (
    <section id={`ai-${section}`} aria-labelledby={`ai-${section}-title`} className="flex scroll-mt-24 flex-col gap-3">
      <h2 id={`ai-${section}-title`} className="font-display text-section text-text">
        {title}
      </h2>
      <p role="alert" className="text-body text-text">
        {t(`sectionError.${section}`)}
      </p>
      <div>
        <Button variant="secondary" onClick={onRetry}>
          {t('sectionError.retry')}
        </Button>
      </div>
    </section>
  );
}

/** A section while it loads: its title, four tiles and a table's rows as a skeleton, with a status line. */
export function AiSectionLoading({ section }: { section: 'quality' | 'releases' | 'cost' }) {
  const t = useTranslations('ops.ai');
  const title = { quality: t('quality.title'), releases: t('releases.title'), cost: t('cost.title') }[section];
  return (
    <section aria-labelledby={`ai-${section}-loading`} className="flex flex-col gap-3">
      <h2 id={`ai-${section}-loading`} className="font-display text-section text-text">
        {title}
      </h2>
      <output className="sr-only">{t(`sectionLoading.${section}`)}</output>
      <div aria-busy="true" className="flex flex-col gap-3">
        {section !== 'releases' && (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-28" />
            ))}
          </div>
        )}
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} className="h-11" />
        ))}
      </div>
    </section>
  );
}

/** Sections 3 to 5, named so the page says what is still to come. */
export function AiLater() {
  const t = useTranslations('ops.ai.later');
  return (
    <section aria-labelledby="ai-later" className="flex flex-col gap-3">
      <h2 id="ai-later" className="font-display text-section text-text">
        {t('title')}
      </h2>
      <ul className="list-disc ps-5 text-body text-text-2">
        <li>{t('use')}</li>
        <li>{t('trust')}</li>
        <li>{t('works')}</li>
      </ul>
    </section>
  );
}
