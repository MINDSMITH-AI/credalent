'use client';

import type { EvalGate, EvalTask } from '@credalent/ai/eval-summary';
import { useTranslations } from '@credalent/i18n/react';
import {
  Card,
  DataTable,
  IconButton,
  NotAvailable,
  Pager,
  StatusBadge,
  ValueBasis,
  type DataTableColumn,
} from '@credalent/ui';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  failed,
  METRICS,
  metricGate,
  type EvalRow,
  type EvalRunHead,
  type EvalTableView,
  type EvalView,
  type Metric,
} from '../domain/evalResults.ts';

// AIV-P1-741: "AI eval set" on Scoring quality. Deviation from the artboard, for the owner to eyeball: no artboard draws
// this section (AQuality gives the frame only), so it follows the console's list pattern (AuditLog: one line a row, an
// arrow for the rest, 10 a page), with the four wider checks as small tiles above the table. "Fairness pairs" reads the
// pair cases counted (AIV-P1-535 has landed); "Ranking benchmark" reads "Not yet available" until AIV-P1-545 adds its
// numbers.

// Floored as the eval's own table is, so 91.99% never reads as 92%.
const percent = (share: number) => Math.floor(share * 1000) / 10;

function Missing() {
  const t = useTranslations('ops.quality');
  return <ValueBasis basis="not-available" label={t('notAvailable')} />;
}

function Gate({ gate, repeats }: { gate: EvalGate; repeats: number }) {
  const t = useTranslations('ops.quality.eval');
  const name = !gate.group && (METRICS as readonly string[]).includes(gate.gate);
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
      <span className="text-text-2">
        {name ? t(`gates.${gate.gate as Metric}`) : t('gates.group', { group: gate.gate })}
      </span>
      {gate.value === null ? (
        <Missing />
      ) : (
        <span>{t('gateValue', { value: percent(gate.value), min: percent(gate.threshold) })}</span>
      )}
      {repeats > 1 && gate.runsPassed !== undefined && (
        <span>{t('runsPassed', { passed: gate.runsPassed, runs: repeats })}</span>
      )}
      {failed(gate) && <StatusBadge status="contradiction" label={t('failed')} />}
    </li>
  );
}

/** One run's result for a task: its verdict, what was run and every gate against its threshold. */
function Side({ task, repeats, children }: { task: EvalTask | null; repeats: number; children?: ReactNode }) {
  const t = useTranslations('ops.quality.eval');
  if (!task) return <Missing />;
  return (
    <div className="flex flex-col items-start gap-1">
      <StatusBadge
        status={task.passed ? 'supported' : 'contradiction'}
        label={task.passed ? t('passed') : t('failed')}
      />
      {children}
      <span className="font-mono text-meta text-text-2">
        {t('ran', {
          prompt: task.promptVersion ?? t('none'),
          deployment: task.deployment ?? t('none'),
          cases: task.cases,
        })}
      </span>
      {task.gates.length === 0 ? (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-text-2">{t('rates')}</span>
          <Missing />
        </span>
      ) : (
        <ul className="flex flex-col gap-1">
          {task.gates.map((gate) => (
            <Gate key={`${gate.group}-${gate.gate}`} gate={gate} repeats={repeats} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** One gate of the recorded run in its column: the value alone, or an icon and both figures when it is below. */
function GateCell({ task, metric }: { task: EvalTask | null; metric: Metric }) {
  const t = useTranslations('ops.quality.eval');
  const tq = useTranslations('ops.quality');
  const gate = metricGate(task, metric);
  if (!gate) return <NotAvailable label={task?.gates.length ? t('notApplicable') : tq('notAvailable')} />;
  if (gate.value === null) return <NotAvailable label={tq('notAvailable')} />;
  const values = { value: percent(gate.value), min: percent(gate.threshold) };
  if (!failed(gate)) return <span className="tabular-nums">{t('percent', values)}</span>;
  return (
    <span className="inline-flex items-center gap-1 font-bold text-err-text tabular-nums">
      <X aria-hidden="true" className="size-3.5 shrink-0" />
      {t('gateBelow', values)}
    </span>
  );
}

function Verdict({ passed }: { passed: boolean }) {
  const t = useTranslations('ops.quality.eval');
  return <StatusBadge status={passed ? 'supported' : 'contradiction'} label={passed ? t('passed') : t('failed')} />;
}

function LiveStatus({ row }: { row: EvalRow }) {
  const t = useTranslations('ops.quality.eval');
  if (!row.live) return <Missing />;
  if (row.outOfDate) return <StatusBadge status="needsValidation" label={t('outOfDate')} />;
  return <Verdict passed={row.live.passed} />;
}

/** Behind the row's arrow: both runs, every gate against its threshold, and what the live run used. */
function Details({ row, recorded, live }: { row: EvalRow; recorded: EvalRunHead | null; live: EvalRunHead | null }) {
  const t = useTranslations('ops.quality.eval');
  const tq = useTranslations('ops.quality');
  const tokens = row.live?.tokens;
  const term = 'text-label text-text';
  return (
    <dl className="grid gap-x-8 gap-y-4 text-body md:grid-cols-2">
      <div className="flex flex-col gap-1">
        <dt className={term}>{dated(t, 'recorded', recorded)}</dt>
        <dd>
          <Side task={row.recorded} repeats={row.repeats.recorded} />
        </dd>
      </div>
      <div className="flex flex-col gap-1">
        <dt className={`${term} flex flex-wrap items-center gap-2`}>
          {dated(t, 'live', live)}
          {row.live && <ValueBasis basis="observed" label={tq('observed')} />}
        </dt>
        <dd className="flex flex-col items-start gap-1">
          <Side task={row.live} repeats={row.repeats.live}>
            {row.outOfDate && (
              <>
                <StatusBadge status="needsValidation" label={t('outOfDate')} />
                <span className="text-meta text-text-2">{t('outOfDateDetail', row.outOfDate)}</span>
              </>
            )}
          </Side>
          <span className="flex flex-wrap items-center gap-2 tabular-nums">
            <span className="text-text-2">{t('columns.tokens')}</span>
            {tokens ? (
              <>
                {t('tokens', tokens)}
                <ValueBasis basis="observed" label={tq('observed')} />
              </>
            ) : (
              <Missing />
            )}
          </span>
          <span className="flex flex-wrap items-center gap-2 tabular-nums">
            <span className="text-text-2">{t('columns.cost')}</span>
            {tokens ? (
              <>
                {t('cost', { usd: tokens.costMicros / 1_000_000 })}
                <ValueBasis basis="projection" label={t('projection')} />
              </>
            ) : (
              <Missing />
            )}
          </span>
        </dd>
      </div>
    </dl>
  );
}

type Translate = ReturnType<typeof useTranslations<'ops.quality.eval'>>;
const dated = (t: Translate, key: 'recorded' | 'live', run: EvalRunHead | null) =>
  run ? t(`columns.${key}Dated`, { at: new Date(run.at), commit: run.commit ?? t('none') }) : t(`columns.${key}`);

type ColumnId = 'task' | 'prompt' | 'cases' | 'result' | 'live';

function TaskName({ task }: { task: string }) {
  return (
    <span className="block truncate font-mono text-meta" title={task}>
      {task}
    </span>
  );
}

function PromptVersion({ row }: { row: EvalRow }) {
  const t = useTranslations('ops.quality.eval');
  const version = row.recorded?.promptVersion;
  if (!version) return <NotAvailable label={t('none')} />;
  return (
    <span className="font-mono text-meta" title={version}>
      {version.slice(version.indexOf('@'))}
    </span>
  );
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const taskCell = (row: EvalRow) => <TaskName task={row.task} />;
const promptCell = (row: EvalRow) => <PromptVersion row={row} />;
const casesCell = (row: EvalRow) => <span className="tabular-nums">{row.recorded?.cases}</span>;
const resultCell = (row: EvalRow) => row.recorded && <Verdict passed={row.recorded.passed} />;
const liveCell = (row: EvalRow) => <LiveStatus row={row} />;

const fails = (row: EvalRow, metric: Metric) => {
  const gate = metricGate(row.recorded, metric);
  return !!gate && failed(gate);
};

const gateColumn = (metric: Metric, header: string, full: string, anyFails: boolean): DataTableColumn<EvalRow> => ({
  // Not the bare metric: the prompt safety gate is `prompt`, as the prompt version's column is.
  id: `gate-${metric}`,
  header,
  headerTitle: full,
  width: anyFails ? '9rem' : '4.25rem',
  nowrap: true,
  cell: (row) => <GateCell task={row.recorded} metric={metric} />,
});

/** The arrow that opens a row's details, first in the row. */
const detailsColumn = (
  header: string,
  label: (open: boolean) => string,
  /** The accessible name: the label, then which task (ten rows would else read the same). */
  name: (open: boolean, task: string) => string,
  table: EvalTableView,
): DataTableColumn<EvalRow> => ({
  id: 'details',
  header,
  actions: true,
  width: '3rem',
  cell: (row) => {
    const open = row.task === table.openTask;
    const Icon = open ? ChevronDown : ChevronRight;
    return (
      <IconButton
        variant="ghost"
        label={label(open)}
        aria-label={name(open, row.task)}
        aria-expanded={open}
        icon={<Icon aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
        onClick={() => table.onToggle(row.task)}
      />
    );
  },
});

// Widths add to 61.5rem (984px), the console's content at a 1280px window; wider, the fixed table shares out the rest.
// With no live run its column is left out and said once above the table, and the task's name takes the room.
// A column holding a failed gate is wider, for "92% of 100% min", and the table then scrolls inside its box.
// Cells are padded 4 px, the lower of the two nearest steps: 8 px would not leave the figures room.
const FIXED =
  '[&_table]:table-fixed [&_th]:overflow-hidden [&_th]:px-1 [&_td:not([colspan])]:overflow-hidden ' +
  '[&_td:not([colspan])]:px-1 [&_th:first-child]:px-1 [&_td:not([colspan]):first-child]:px-1 ' +
  '[&_th:last-child]:pe-1 [&_td:not([colspan]):last-child]:pe-1';

export function EvalResults({ view, table }: { view: EvalView; table: EvalTableView }) {
  const t = useTranslations('ops.quality.eval');
  const tq = useTranslations('ops.quality');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const { recorded, live, coverage, pairs } = view;

  const column = (id: ColumnId, width: string, cell: (row: EvalRow) => ReactNode): DataTableColumn<EvalRow> => ({
    id,
    header: t(`columns.${id}`),
    width,
    nowrap: true,
    cell,
  });
  const columns: DataTableColumn<EvalRow>[] = [
    detailsColumn(
      t('columns.details'),
      (open) => t(open ? 'hideDetails' : 'showDetails'),
      (open, task) => t('detailsOf', { label: t(open ? 'hideDetails' : 'showDetails'), task }),
      table,
    ),
    column('task', live ? '10.25rem' : '16.25rem', taskCell),
    column('prompt', '3.5rem', promptCell),
    column('cases', '3rem', casesCell),
    column('result', '6rem', resultCell),
    ...view.metrics.map((metric) =>
      gateColumn(
        metric,
        t(`short.${metric}`),
        t(`gates.${metric}`),
        view.rows.some((row) => fails(row, metric)),
      ),
    ),
    ...(live ? [column('live', '6rem', liveCell)] : []),
  ];

  // Each wider check: its reading and the run it was observed in; null reads "Not yet available".
  const checks: { id: 'coverage' | 'threeRuns' | 'pairs' | 'ranking'; text: string | null; run: EvalRunHead | null }[] =
    [
      { id: 'coverage', text: coverage && t('checks.coverageReading', coverage), run: recorded },
      {
        id: 'threeRuns',
        text: live && live.repeats > 1 ? t('checks.threeRunsReading', { runs: live.repeats }) : null,
        run: live,
      },
      { id: 'pairs', text: pairs && t('checks.pairsReading', pairs), run: recorded },
      { id: 'ranking', text: null, run: null },
    ];
  return (
    <section aria-labelledby="quality-eval" className="flex flex-col gap-3">
      <h2 id="quality-eval" className="font-display text-section text-text">
        {t('title')}
      </h2>
      {view.rows.length === 0 ? (
        <p className="text-body text-text-2">{t('empty')}</p>
      ) : (
        <>
          <p className="max-w-[72ch] text-body text-text-2">{t('intro')}</p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {checks.map(({ id, text, run }) => (
              <Card key={id} className="min-w-0">
                <dl className="flex flex-col gap-1">
                  <dt className="text-label text-text-2">{t(`checks.${id}`)}</dt>
                  {text && run ? (
                    <>
                      <dd className="text-body text-text">{text}</dd>
                      <dd className="flex flex-wrap items-center gap-x-2 text-meta text-text-2">
                        <ValueBasis basis="observed" label={tq('observed')} />
                        <span>
                          {run.commit
                            ? t('checks.dated', { at: new Date(run.at), commit: run.commit })
                            : t('checks.date', { at: new Date(run.at) })}
                        </span>
                      </dd>
                    </>
                  ) : (
                    <dd>
                      <Missing />
                    </dd>
                  )}
                </dl>
              </Card>
            ))}
          </div>
          <DataTable
            className={FIXED}
            caption={t('caption')}
            columns={columns}
            toolbar={
              <p className="flex flex-wrap items-center gap-2 text-meta text-text-2">
                {dated(t, 'recorded', recorded)}
                {recorded && <ValueBasis basis="observed" label={tq('observed')} />}
                {!live && (
                  <>
                    <span>{t('columns.live')}</span>
                    <Missing />
                  </>
                )}
              </p>
            }
            renderDetails={(row) =>
              row.task === table.openTask && <Details row={row} recorded={recorded} live={live} />
            }
            stackBelow={{
              title: 'task',
              action: 'details',
              sortLabel: tc('sortLabel'),
              ascendingLabel: tc('ascending'),
              descendingLabel: tc('descending'),
            }}
            rows={table.rows}
            getRowId={(row) => row.task}
            emptyMessage={t('empty')}
            footer={
              <Pager
                page={table.page}
                pages={table.pages}
                onPage={table.onPage}
                summary={tp('summary', {
                  from: table.from + 1,
                  to: table.from + table.rows.length,
                  total: table.total,
                })}
                // Its own name: the workspaces table above has a pager too (axe landmark-unique).
                label={t('pagerLabel')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page: table.page + 1, pages: table.pages })}
              />
            }
          />
        </>
      )}
    </section>
  );
}
