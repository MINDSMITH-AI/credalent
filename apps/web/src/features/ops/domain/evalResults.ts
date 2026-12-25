import type { EvalGate, EvalRun, EvalSummary, EvalTask } from '@credalent/ai/eval-summary';

// "AI eval set" on Scoring quality (AIV-P1-741): the committed eval summary as the section draws it. Pure (ADR-003).
// Numbers, task ids, prompt versions and deployments only.

export type EvalRunHead = { at: string; commit: string | null; repeats: number };

export type EvalRow = {
  task: string;
  recorded: EvalTask | null;
  live: EvalTask | null;
  /** Runs of each case, in the recorded and in the live run. */
  repeats: { recorded: number; live: number };
  /** The live run used another prompt version than the recorded section's, which is the code's. */
  outOfDate: { live: string; current: string } | null;
};

/** The metric gates of run.ts, in the table's column order; the case-group gates show in a row's details. */
export const METRICS = [
  'citationValidity',
  'contract',
  'claimLabelling',
  'fieldMatch',
  'safety',
  'judge',
  'prompt',
] as const;
export type Metric = (typeof METRICS)[number];

export const failed = (gate: EvalGate) => gate.value !== null && gate.value < gate.threshold;
export const metricGate = (task: EvalTask | null, metric: Metric) =>
  task?.gates.find((g) => !g.group && g.gate === metric);

/** The table's page and its one open row, as the controller hands them to the component. */
export type EvalTableView = {
  rows: EvalRow[];
  page: number;
  pages: number;
  total: number;
  from: number;
  openTask: string | null;
  onPage: (page: number) => void;
  onToggle: (task: string) => void;
};

export type EvalView = {
  /** The metrics any recorded task has a gate for: one column each. */
  metrics: Metric[];
  recorded: EvalRunHead | null;
  live: EvalRunHead | null;
  rows: EvalRow[];
  coverage: { filled: number; gap: number; notApplicable: number } | null;
  /** Counterfactual pair cases in the recorded set; null when there is none. */
  pairs: { cases: number; tasks: number } | null;
};

// The recorded run carries no commit; a live one does.
const head = (run: (EvalRun & { commit?: string | null }) | undefined): EvalRunHead | null =>
  run ? { at: run.at, commit: run.commit?.slice(0, 7) ?? null, repeats: run.repeats } : null;

const byTask = (run: EvalRun | undefined) => new Map(run?.tasks.map((t) => [t.task, t]));

export function evalView({ recorded, live }: EvalSummary): EvalView {
  const [a, b] = [byTask(recorded), byTask(live)];
  const paired = recorded?.tasks.filter((t) => t.pairCases > 0) ?? [];
  const passes = (task: string) => a.get(task)?.passed !== false && b.get(task)?.passed !== false;
  return {
    recorded: head(recorded),
    live: head(live),
    metrics: METRICS.filter((metric) => recorded?.tasks.some((t) => metricGate(t, metric))),
    // The recorded tasks only: a task since dropped from the set would otherwise stay listed from an old live run.
    // Failing first, then by name.
    rows: [...a.keys()]
      .toSorted((x, y) => Number(passes(x)) - Number(passes(y)) || x.localeCompare(y, 'en'))
      .map((task) => {
        const current = a.get(task)?.promptVersion;
        const used = b.get(task)?.promptVersion;
        return {
          task,
          recorded: a.get(task) ?? null,
          live: b.get(task) ?? null,
          repeats: { recorded: recorded?.repeats ?? 1, live: live?.repeats ?? 1 },
          outOfDate: current && used && current !== used ? { live: used, current } : null,
        };
      }),
    coverage: recorded?.coverage ?? null,
    pairs: paired.length ? { cases: paired.reduce((n, t) => n + t.pairCases, 0), tasks: paired.length } : null,
  };
}
