import { evalSummary, type EvalTask } from '@credalent/ai/eval-summary';
import { describe, expect, it } from 'vitest';
import { evalView } from './evalResults.ts';

// AIV-P1-741: the section's view of the summary. Numbers only.
const task = (over: Partial<EvalTask> = {}): EvalTask => ({
  task: 'evidence.parseCv',
  promptVersion: 'evidence.parseCv@7',
  deployment: 'gpt-main',
  cases: 2,
  pairCases: 0,
  passed: true,
  gates: [],
  ...over,
});
const run = (tasks: EvalTask[]) => ({ at: '2026-12-25T08:00:00.000Z', repeats: 1, tasks });
const liveRun = (tasks: EvalTask[]) => ({ ...run(tasks), commit: 'e24e7fa8e6baa876' });

describe('evalView', () => {
  it('no run at all gives no rows, coverage or pairs', () => {
    expect(evalView({})).toEqual({ recorded: null, live: null, rows: [], coverage: null, pairs: null });
  });

  it('a task with no live run has none, and is not out of date', () => {
    const view = evalView({
      recorded: { ...run([task({ pairCases: 2 })]), coverage: { filled: 1, gap: 0, notApplicable: 2 } },
    });
    expect(view.rows).toEqual([expect.objectContaining({ live: null, outOfDate: null })]);
    expect(view.pairs).toEqual({ cases: 2, tasks: 1 });
    expect(view.recorded?.commit).toBeNull();
  });

  it('a live run on an earlier prompt version is out of date, with both versions', () => {
    const view = evalView({
      recorded: { ...run([task()]), coverage: { filled: 1, gap: 0, notApplicable: 2 } },
      live: liveRun([task({ promptVersion: 'evidence.parseCv@6', passed: false })]),
    });
    expect(view.rows[0]?.outOfDate).toEqual({ live: 'evidence.parseCv@6', current: 'evidence.parseCv@7' });
    expect(view.rows[0]?.live?.passed).toBe(false);
    expect(view.live?.commit).toBe('e24e7fa');
  });

  it('a task only the old live run has is not listed', () => {
    const view = evalView({
      recorded: { ...run([task()]), coverage: { filled: 1, gap: 0, notApplicable: 2 } },
      live: liveRun([task({ task: 'evidence.gone' })]),
    });
    expect(view.rows.map((row) => row.task)).toEqual(['evidence.parseCv']);
  });

  it('the committed summary has a row for every task and the judge, once each', () => {
    const tasks = evalView(evalSummary()).rows.map((row) => row.task);
    expect(new Set(tasks).size).toBe(tasks.length);
    expect(tasks).toContain('evals.judge');
  });
});
