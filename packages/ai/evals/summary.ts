import { z } from 'zod';
import committed from './summary.json' with { type: 'json' };

// AIV-P1-741: the numbers-only summary of the eval set's last recorded and live runs, committed as summary.json and
// shown to the platform operator. Strict: an unknown field fails, and every string is an id, a date or a commit, so no
// case id, case, prompt or answer text, failure line or name can be carried. The web imports this file alone, so it
// stays free of the golden set and the run harness (summarise.ts writes the JSON).

const count = z.number().int().min(0);
const share = z.number().min(0).max(1);
const id = z.string().regex(/^[A-Za-z]+(?:[.-][A-Za-z]+)*(?:@\d+)?$/);

const gate = z.strictObject({
  /** A metric of run.ts, or a case group's id. */
  gate: id,
  group: z.boolean(),
  value: share.nullable(),
  threshold: share,
  /** A repeated run: the fewest runs any case passed this gate in. */
  runsPassed: count.optional(),
});

const task = z.strictObject({
  task: id,
  promptVersion: id.nullable(),
  deployment: id.nullable(),
  cases: count,
  /** Cases that are part of a counterfactual pair (pairs.ts). */
  pairCases: count,
  passed: z.boolean(),
  gates: z.array(gate),
  tokens: z.strictObject({ spent: count, cap: count, costMicros: count }).optional(),
});

const run = z.strictObject({
  at: z.iso.datetime(),
  commit: z
    .string()
    .regex(/^[0-9a-f]{7,40}$/)
    .nullable(),
  /** Runs of each case. */
  repeats: z.number().int().min(1),
  tasks: z.array(task),
});

export const summarySchema = z.strictObject({
  recorded: run.extend({ coverage: z.strictObject({ filled: count, gap: count, notApplicable: count }) }).optional(),
  live: run.optional(),
});

export type EvalSummary = z.infer<typeof summarySchema>;
export type EvalRun = z.infer<typeof run>;
export type EvalTask = z.infer<typeof task>;
export type EvalGate = z.infer<typeof gate>;

export const evalSummary = (): EvalSummary => summarySchema.parse(committed);
