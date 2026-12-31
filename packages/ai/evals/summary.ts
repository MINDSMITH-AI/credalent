import { z } from 'zod';
import type { Deployment } from '../src/config.ts';
import committed from './summary.json' with { type: 'json' };

// AIV-P1-741: the numbers-only summary of the eval set's last recorded and live runs, committed as summary.json and
// shown to the platform operator. Strict: an unknown field fails, and every string is a task name, a prompt version, a
// deployment, a gate, a date or a commit, so no prompt or answer text, failure line or name of a person can be carried,
// nor a case id (kebab-case, no dot). Deployments and gates are closed lists; a task name and a prompt version are held
// to their shape only, and what fills them is the reducer's choice of fields (reduce.ts). The web imports this file
// alone, so it stays free of the golden set and the run harness (summarise.ts writes the JSON).

const count = z.number().int().min(0);
const share = z.number().min(0).max(1);
// A lowercase area, a dot and a camel-case name.
const TASK = '[a-z]+\\.[a-z]+(?:[A-Z][a-z]*)*';
const taskName = z.string().regex(new RegExp(`^${TASK}$`));
const promptVersion = z.string().regex(new RegExp(`^${TASK}@\\d+$`));
const deployment = z.enum(['gpt-main', 'gpt-light', 'embedding-main', 'gpt-judge'] satisfies Deployment[]);
// run.ts's metrics, then config.ts's case groups; summary.test.ts holds both lists to this one.
const gateName = z.enum([
  'citationValidity',
  'contract',
  'claimLabelling',
  'fieldMatch',
  'safety',
  'judge',
  'prompt',
  'consistent',
  'contradiction',
  'domain',
  'fairness',
  'none',
  'nothing-drafted',
]);

const gate = z.strictObject({
  /** A metric of run.ts, or a case group's id. */
  gate: gateName,
  group: z.boolean(),
  value: share.nullable(),
  threshold: share,
  /** A repeated run: the fewest runs any case passed this gate in. */
  runsPassed: count.optional(),
});

const task = z.strictObject({
  task: taskName,
  promptVersion: promptVersion.nullable(),
  deployment: deployment.nullable(),
  cases: count,
  /** Cases that are part of a counterfactual pair (pairs.ts). */
  pairCases: count,
  passed: z.boolean(),
  gates: z.array(gate),
  tokens: z.strictObject({ spent: count, cap: count, costMicros: count }).optional(),
});

const run = z.strictObject({
  at: z.iso.datetime(),
  /** Runs of each case. */
  repeats: z.number().int().min(1),
  tasks: z.array(task),
});

export const summarySchema = z.strictObject({
  // No commit: it is regenerated with the code it is committed with, and a branch commit does not survive the squash.
  recorded: run.extend({ coverage: z.strictObject({ filled: count, gap: count, notApplicable: count }) }).optional(),
  live: run
    .extend({
      commit: z
        .string()
        .regex(/^[0-9a-f]{7,40}$/)
        .nullable(),
    })
    .optional(),
});

export type EvalSummary = z.infer<typeof summarySchema>;
export type EvalRun = z.infer<typeof run>;
export type EvalTask = z.infer<typeof task>;
export type EvalGate = z.infer<typeof gate>;

export const evalSummary = (): EvalSummary => summarySchema.parse(committed);
