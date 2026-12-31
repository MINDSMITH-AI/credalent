// pnpm ai:eval [--task <name> [--case <id>]...] [--live [--repeat <n>] [--record]] [--dir <golden dir>]
// [--out <results.json>] (AIV-P0-029).
// --record writes each live answer and its stamps into the case's YAML and prints case ids only (AIV-P1-110).
// --repeat runs each case n times live and reports each mapping case's spread (AIV-P1-160). A citation or safety check
// must pass every run, any other two in three (AIV-P1-534); drafted competency names and weights must agree in every run (#1508).
// The manual ai-eval run uses 3.
// Scores the recorded answers by default: deterministic, free and offline. --live asks the dev AI deployment instead
// (ADR-011: synthetic data only), each task within its own liveTaskTokenCap (AIV-P1-211); AI_LIGHT_DEPLOYMENT=on runs the
// `light` tasks on gpt-light, as in the apps (AIV-P1-791). Exits 1 when a threshold fails or a case meets a spent budget,
// 2 on a usage error.
import { appendFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { deployments } from '../src/config.ts';
import { providerFromEnv } from '../src/providers.ts';
import { aiServiceFromEnv } from '../src/service.ts';
import { liveTaskTokenCap, taskThresholds } from './config.ts';
import { loadGolden, loadJudgeCases, onlyForm } from './golden.ts';
import { recorder } from './record.ts';
import {
  evalCost,
  judgePrompt,
  matchPrompt,
  runEval,
  spreadLine,
  suggestionPrompt,
  summaryTable,
  tokenTotals,
} from './run.ts';

const usage = (message: string): never => {
  console.error(
    `${message}\nUsage: pnpm ai:eval [--task <name> [--case <id>]...] [--live [--repeat <n>] [--record]] [--dir <golden dir>] [--out <file.json>]`,
  );
  process.exit(2);
};

const { values } = parseArgs({
  options: {
    task: { type: 'string' },
    live: { type: 'boolean', default: false },
    dir: { type: 'string', default: import.meta.dirname },
    out: { type: 'string' },
    repeat: { type: 'string' },
    record: { type: 'boolean', default: false },
    case: { type: 'string', multiple: true },
  },
});
if (values.record && !values.live) usage('--record needs --live');
if (values.case && !values.task) usage('--case needs --task');
// Recorded answers never change between runs, so a repeat without the model would report no spread at all.
if (values.repeat !== undefined && !values.live) usage('--repeat needs --live');
const repeat = Number(values.repeat ?? 1);
// Each pass gets its own task caps, so a repeat spends up to `repeat` times liveTaskTokenCap: kept small.
if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10) usage('--repeat needs a whole number of runs, 1 to 10');
if (values.record && repeat > 1) usage('--record takes one run, not --repeat');

// AIV-P2-084: the judge's own golden cases run as the pseudo-task evals.judge.
const JUDGE = 'evals.judge';
const { golden, judgeCases } = (() => {
  try {
    const loaded = loadGolden(values.dir);
    return { golden: loaded, judgeCases: loadJudgeCases(values.dir, loaded) };
  } catch (error) {
    return usage(error instanceof Error ? error.message : 'invalid golden set');
  }
})();
for (const task of golden.keys()) if (!taskThresholds[task]) usage(`No thresholds for task ${task} in evals/config.ts`);
// Before any scoring, so a typo is a usage error (exit 2), never a failed threshold, and a live run spends nothing.
for (const [task, cases] of golden)
  for (const c of cases)
    if (c.group !== undefined && !taskThresholds[task]?.groups?.[c.group])
      usage(`${task}/${c.id}: no group ${c.group} in evals/config.ts`);
// AIV-P1-541: `only` compares exactly and the suggestion judge reads a list, so either path would go unscored or wrong.
for (const [task, cases] of golden) {
  const { meaning = [], suggestions } = taskThresholds[task] ?? {};
  const inexact = new Set([...meaning, ...(suggestions ? [`${suggestions}.name`] : [])]);
  for (const c of cases)
    for (const [path, value] of Object.entries(c.expected.match ?? {}))
      if (inexact.has(path) && onlyForm.safeParse(value).success)
        usage(`${task}/${c.id}: \`only\` cannot be used on ${path}`);
}
if (values.task && !golden.has(values.task) && !(values.task === JUDGE && judgeCases.length))
  usage(`No golden cases for task ${values.task}`);
// The real path, so another spelling of the folder (a link, or a different case on macOS) is refused too.
if (
  values.record &&
  `${realpathSync.native(values.dir)}${sep}`.startsWith(
    `${realpathSync.native(join(import.meta.dirname, 'fixtures'))}${sep}`,
  )
)
  usage('--record never writes the failing fixtures');
const chosen = values.task === JUDGE ? judgeCases : (golden.get(values.task ?? '') ?? []);
for (const id of values.case ?? []) if (!chosen.some((c) => c.id === id)) usage(`No golden case ${values.task}/${id}`);
// Their verdicts live in evals/judge, which a recording never writes: running them would only spend tokens.
if (values.record && values.task === JUDGE) usage('--record never writes the judge golden cases');
const wanted = (c: { id: string }) => !values.case || values.case.includes(c.id);
const tasks = [...golden].flatMap(([task, cases]): [string, typeof cases][] =>
  !values.task || task === values.task ? [[task, cases.filter(wanted)]] : [],
);

// Dev and local only: the golden set is synthetic, but a run must never spend a pilot workspace's model.
if (values.live && process.env['APP_ENV'] !== 'dev' && process.env['APP_ENV'] !== 'local')
  usage('--live needs APP_ENV=dev or local');
// A fake answer recorded as golden would defeat the gate.
if (values.record && process.env['AI_PROVIDER'] === 'fake') usage('--record needs the real dev deployment');
const light = process.env['AI_LIGHT_DEPLOYMENT'] === 'on';
// A recording's promptHash names the deployment CI checks it against, which is the task's own, never gpt-light.
if (values.record && light) usage('--record needs AI_LIGHT_DEPLOYMENT off');
const live = values.live
  ? { provider: providerFromEnv(process.env), service: aiServiceFromEnv(process.env), caps: liveTaskTokenCap, light }
  : undefined;

const reports = await runEval(
  tasks,
  !values.record && (!values.task || values.task === JUDGE) ? judgeCases.filter(wanted) : [],
  live,
  console.log,
  repeat,
  values.record ? recorder(values.dir, console.log) : undefined,
);

const spreads = reports.flatMap((report) => report.spreads ?? []).map(spreadLine);
const summary = `${reports.length ? summaryTable(reports) : 'No task ran.'}${spreads.length ? `\n\n${spreads.join('\n')}` : ''}`;
console.log(`\n${summary}`);
// A case a spent budget stopped has failed its task (evaluateTask), so a starved run exits 1 too.
const passed = reports.every((report) => report.passed);
const stepSummary = process.env['GITHUB_STEP_SUMMARY'];
if (stepSummary) appendFileSync(stepSummary, `### AI eval (${values.live ? 'live' : 'recorded'})\n\n${summary}\n`);
if (values.out) {
  const at = new Date().toISOString();
  const mode = values.live ? 'live' : 'recorded';
  // The judge's prompt id and the deployments' models, so a trend can tell a prompt change from a model change.
  const versions = { judge: judgePrompt.id, match: matchPrompt.id, suggestion: suggestionPrompt.id, deployments };
  const tokens = tokenTotals(reports);
  const results = {
    at,
    mode,
    commit: process.env['GITHUB_SHA'],
    versions,
    passed,
    tokens,
    cost: evalCost(tokens),
    reports,
  };
  writeFileSync(values.out, `${JSON.stringify(results, null, 2)}\n`);
}
process.exit(passed ? 0 : 1);
