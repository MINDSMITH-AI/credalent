import type { EvalRun, EvalSummary, EvalTask } from '@credalent/ai/eval-summary';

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

export type EvalView = {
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
  return {
    recorded: head(recorded),
    live: head(live),
    // The recorded tasks only: a task since dropped from the set would otherwise stay listed from an old live run.
    rows: [...a.keys()].map((task) => {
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
