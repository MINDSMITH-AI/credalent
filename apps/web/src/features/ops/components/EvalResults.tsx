'use client';

import type { EvalGate, EvalTask } from '@credalent/ai/eval-summary';
import { useTranslations } from '@credalent/i18n/react';
import { DataTable, StatusBadge, ValueBasis, type DataTableColumn, type ValueBasisKind } from '@credalent/ui';
import type { ReactNode } from 'react';
import type { EvalRow, EvalRunHead, EvalView } from '../domain/evalResults.ts';

// AIV-P1-741: "AI eval set" on Scoring quality. Deviation from the artboard, for the owner to eyeball: no artboard draws
// this section (AQuality gives the frame only), so it follows the page's table pattern, with the four wider checks as
// lines under the table. "Fairness pairs" reads the pair cases counted (AIV-P1-535 has landed); "Ranking benchmark"
// reads "Not yet available" until AIV-P1-545 adds its numbers.

const METRICS = ['citationValidity', 'contract', 'claimLabelling', 'fieldMatch', 'safety', 'judge', 'prompt'] as const;
type Metric = (typeof METRICS)[number];

// Floored as the eval's own table is, so 91.99% never reads as 92%.
const percent = (share: number) => Math.floor(share * 1000) / 10;

function Missing() {
  const t = useTranslations('ops.quality');
  return <ValueBasis basis="not-available" label={t('notAvailable')} />;
}

function Gate({ gate, repeats }: { gate: EvalGate; repeats: number }) {
  const t = useTranslations('ops.quality.eval');
  const name = !gate.group && (METRICS as readonly string[]).includes(gate.gate);
  const failed = gate.value !== null && gate.value < gate.threshold;
  return (
    <li className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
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
      {failed && <StatusBadge status="contradiction" label={t('failed')} />}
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
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-text-2">{t('rates')}</span>
          <Missing />
        </span>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {task.gates.map((gate) => (
            <Gate key={`${gate.group}-${gate.gate}`} gate={gate} repeats={repeats} />
          ))}
        </ul>
      )}
    </div>
  );
}

function LiveCell({ row }: { row: EvalRow }) {
  const t = useTranslations('ops.quality.eval');
  return (
    <Side task={row.live} repeats={row.repeats.live}>
      {row.outOfDate && (
        <>
          <StatusBadge status="needsValidation" label={t('outOfDate')} />
          <span className="text-meta text-text-2">{t('outOfDateDetail', row.outOfDate)}</span>
        </>
      )}
    </Side>
  );
}

function TokensCell({ row }: { row: EvalRow }) {
  const t = useTranslations('ops.quality.eval');
  return row.live?.tokens ? <span className="tabular-nums">{t('tokens', row.live.tokens)}</span> : <Missing />;
}

function CostCell({ row }: { row: EvalRow }) {
  const t = useTranslations('ops.quality.eval');
  if (!row.live?.tokens) return <Missing />;
  return <span className="tabular-nums">{t('cost', { usd: row.live.tokens.costMicros / 1_000_000 })}</span>;
}

type ColumnId = 'task' | 'recorded' | 'live' | 'tokens' | 'cost';
// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<EvalRow>, 'header' | 'basis'> & { id: ColumnId })[] = [
  { id: 'task', cell: (row) => <span className="font-mono text-meta">{row.task}</span> },
  { id: 'recorded', cell: (row) => <Side task={row.recorded} repeats={row.repeats.recorded} /> },
  { id: 'live', cell: (row) => <LiveCell row={row} /> },
  { id: 'tokens', cell: (row) => <TokensCell row={row} /> },
  { id: 'cost', nowrap: true, cell: (row) => <CostCell row={row} /> },
];

export function EvalResults({ view }: { view: EvalView }) {
  const t = useTranslations('ops.quality.eval');
  const tq = useTranslations('ops.quality');
  const tc = useTranslations('tableCards');
  const { recorded, live, coverage, pairs } = view;
  const basis = (run: EvalRunHead | null, kind: ValueBasisKind = 'observed') =>
    run
      ? { kind, label: kind === 'projection' ? t('projection') : tq('observed') }
      : { kind: 'not-available' as const, label: tq('notAvailable') };
  const dated = (key: 'recorded' | 'live', run: EvalRunHead | null) =>
    run ? t(`columns.${key}Dated`, { at: new Date(run.at), commit: run.commit ?? t('none') }) : t(`columns.${key}`);
  const headers: Record<ColumnId, { header: string; basis?: { kind: ValueBasisKind; label: string } }> = {
    task: { header: t('columns.task') },
    recorded: { header: dated('recorded', recorded), basis: basis(recorded) },
    live: { header: dated('live', live), basis: basis(live) },
    tokens: { header: t('columns.tokens'), basis: basis(live) },
    cost: { header: t('columns.cost'), basis: basis(live, 'projection') },
  };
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
          <DataTable
            caption={t('caption')}
            columns={cells.map((column) => ({ ...column, ...headers[column.id] }))}
            stackBelow={{
              title: 'task',
              sortLabel: tc('sortLabel'),
              ascendingLabel: tc('ascending'),
              descendingLabel: tc('descending'),
            }}
            rows={view.rows}
            getRowId={(row) => row.task}
            emptyMessage={t('empty')}
          />
          <dl className="flex flex-col gap-2 text-body">
            {checks.map(({ id, text, run }) => (
              <div key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <dt className="font-bold text-text-2">{t(`checks.${id}`)}</dt>
                <dd className="flex flex-wrap items-center gap-x-3 gap-y-1 text-text">
                  {text && run ? (
                    <>
                      <span>{text}</span>
                      <ValueBasis basis="observed" label={tq('observed')} />
                      <span className="text-meta text-text-2">
                        {run.commit
                          ? t('checks.dated', { at: new Date(run.at), commit: run.commit })
                          : t('checks.date', { at: new Date(run.at) })}
                      </span>
                    </>
                  ) : (
                    <Missing />
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}
