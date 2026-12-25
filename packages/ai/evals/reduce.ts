import { z } from 'zod';
import { coverage, declaredIn } from './coverage.ts';
import { loadGolden, loadJudgeCases, type GoldenCase } from './golden.ts';
import { runEval } from './run.ts';
import { summarySchema, type EvalSummary } from './summary.ts';

// AIV-P1-741: a results file (`pnpm ai:eval --out`) into a section of summary.json.

// Only these fields are read: everything else in a results file (case ids, errors, failure lines, spreads) is stripped
// here and cannot reach the summary.
const results = z.object({
  at: z.string(),
  mode: z.enum(['recorded', 'live']),
  commit: z.string().nullish(),
  reports: z.array(
    z.object({
      task: z.string(),
      passed: z.boolean(),
      promptVersion: z.string().nullish(),
      deployment: z.string().nullish(),
      cases: z.array(z.object({ runs: z.number().optional(), passes: z.record(z.string(), z.number()).optional() })),
      rates: z.record(z.string(), z.number().nullable()),
      thresholds: z.record(z.string(), z.number()),
      groups: z.array(z.object({ group: z.string(), n: z.number(), total: z.number(), min: z.number() })),
      tokens: z.object({ spent: z.number(), cap: z.number(), costMicros: z.number() }).optional(),
    }),
  ),
});

// Plain strings here: `reduce` parses the result with the strict schema, which decides.
function runOf(file: z.infer<typeof results>, golden: Map<string, GoldenCase[]>) {
  const given = new Set(file.reports.map((report) => report.task));
  const missing = [...golden.keys(), 'evals.judge'].filter((task) => !given.has(task));
  if (missing.length) throw new Error(`the results file is a partial run, it lacks: ${missing.join(', ')}`);
  return {
    at: file.at,
    repeats: Math.max(1, ...file.reports.flatMap((report) => report.cases.map((c) => c.runs ?? 1))),
    tasks: file.reports.map((report) => ({
      task: report.task,
      promptVersion: report.promptVersion ?? null,
      deployment: report.deployment ?? null,
      cases: report.cases.length,
      pairCases: golden.get(report.task)?.filter((c) => c.pair).length ?? 0,
      passed: report.passed,
      gates: [
        ...Object.entries(report.rates).flatMap(([gate, value]) => {
          const threshold = report.thresholds[gate];
          if (value === null || threshold === undefined) return [];
          const passes = report.cases.flatMap((c) => c.passes?.[gate] ?? []);
          return [{ gate, group: false, value, threshold, ...(passes.length && { runsPassed: Math.min(...passes) }) }];
        }),
        ...report.groups.map(({ group, n, total, min }) => ({
          gate: group,
          group: true,
          value: total ? n / total : null,
          threshold: min,
        })),
      ],
      ...(report.tokens && { tokens: report.tokens }),
    })),
  };
}

/** `current` with the section the results file is for replaced, checked against the strict schema. */
export function reduce(current: EvalSummary, input: unknown, dir: string = import.meta.dirname): EvalSummary {
  const file = results.parse(input);
  const golden = loadGolden(dir);
  const run = runOf(file, golden);
  if (file.mode === 'live') return summarySchema.parse({ ...current, live: { ...run, commit: file.commit ?? null } });
  const cells = coverage(golden, declaredIn(dir)).grid.flatMap((row) => row.row);
  const gap = cells.filter((c) => c === 'EMPTY').length;
  const notApplicable = cells.filter((c) => c === 'n/a').length;
  return summarySchema.parse({
    ...current,
    recorded: { ...run, coverage: { filled: cells.length - gap - notApplicable, gap, notApplicable } },
  });
}

/** A fresh recorded run of the whole set, as cli.ts's `--out` writes it: free, offline, no model call. */
export async function recordedResults(dir: string = import.meta.dirname) {
  const golden = loadGolden(dir);
  const reports = await runEval([...golden], loadJudgeCases(dir, golden), undefined, () => {});
  return { at: new Date().toISOString(), mode: 'recorded' as const, reports };
}
