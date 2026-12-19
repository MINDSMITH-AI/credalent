// AIV-P1-123: one issue per failing workflow, and a bug per spec that passed only on retry.
//   node infra/scripts/notify-failure.mjs --title "Nightly pilot journey failed" --outcome <outcome> --run <url> [--results tests/e2e/results.json]
// The issue holds the run URL and spec titles only: never a report, a screenshot or a value from the page (AGENTS.md 1.2).
// Run with GH_TOKEN and `issues: write`. --outcome: "failure" opens or updates the issue, "success" closes it, anything else
// (e.g. "report") does neither. Flaky-spec bugs are filed on every outcome; "Passed on retry" goes to the run summary.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

/** Failed specs, and specs that failed first and then passed, from Playwright's JSON report. */
export function readResults(report) {
  const failed = [];
  const retried = [];
  const walk = (suite, file) => {
    for (const spec of suite.specs ?? []) {
      const name = `${spec.file ?? file} > ${spec.title}`;
      const results = spec.tests?.flatMap((t) => t.results ?? []) ?? [];
      if (!spec.ok) failed.push(name);
      else if (results.length > 1) retried.push(name);
    }
    for (const child of suite.suites ?? []) walk(child, suite.file ?? file);
  };
  for (const suite of report.suites ?? []) walk(suite, suite.file);
  return { failed, retried };
}

/** `gh(args)` runs the GitHub CLI and returns its output; injected so the logic is tested without it. */
export function notify({ gh, title, outcome, runUrl, failed = [], retried = [] }) {
  const open = (t) =>
    JSON.parse(gh(['issue', 'list', '--state', 'open', '--label', 'ci', '--limit', '200', '--json', 'number,title']))
      .filter((i) => i.title === t)
      .map((i) => i.number)[0];
  // The ci label was lost when the repository moved (AIV-P1-683): `--force` makes it whether or not it exists, so the
  // create below never fails on a missing label. Labels are under `issues: write`, which the caller already holds.
  const create = (t, text) => {
    gh(['label', 'create', 'ci', '--color', 'BFD4F2', '--description', 'Opened by a failing CI run', '--force']);
    gh(['issue', 'create', '--title', t, '--label', 'bug,ci', '--body', text]);
  };
  const body = (list) =>
    `Run: ${runUrl}\n\n${list.length ? list.map((n) => `- ${n}`).join('\n') : 'No spec failed: see the run.'}`;

  const existing = open(title);
  if (outcome === 'failure') {
    if (existing) gh(['issue', 'comment', String(existing), '--body', body(failed)]);
    else create(title, body(failed));
  } else if (outcome === 'success' && existing) {
    gh(['issue', 'comment', String(existing), '--body', `Green again: ${runUrl}`]);
    gh(['issue', 'close', String(existing)]);
  }
  // A spec that passed only on retry is flaky, not fixed: one bug each (never a skip or a longer timeout, AGENTS.md 2.7).
  for (const name of retried) {
    const flaky = `Flaky spec: ${name}`;
    const found = open(flaky);
    if (found) gh(['issue', 'comment', String(found), '--body', `Passed only on retry again: ${runUrl}`]);
    else create(flaky, `Passed only on retry.\n\nRun: ${runUrl}`);
  }
}

/** The run summary's "Passed on retry" section. */
export const summary = (retried) =>
  `## Passed on retry\n\n${retried.length ? retried.map((n) => `- ${n}`).join('\n') : 'None.'}\n`;

/** The command line; `--results` is optional, the other three are required. */
export function parseCli(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      title: { type: 'string' },
      outcome: { type: 'string' },
      run: { type: 'string' },
      results: { type: 'string' },
    },
  });
  for (const name of ['title', 'outcome', 'run']) if (!values[name]) throw new Error(`--${name} is required`);
  return values;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { title, outcome, run, results } = parseCli(process.argv.slice(2));
  const { failed, retried } =
    results && existsSync(results)
      ? readResults(JSON.parse(readFileSync(results, 'utf8')))
      : { failed: [], retried: [] };
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(retried));
  notify({
    gh: (args) => execFileSync('gh', args, { encoding: 'utf8' }),
    title,
    outcome,
    runUrl: run,
    failed,
    retried,
  });
}
