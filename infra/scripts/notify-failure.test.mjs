// node --test infra/scripts (pr.yml): the failure notification's open, update and close rules (AIV-P1-123).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notify, parseCli, readResults, summary } from './notify-failure.mjs';

const TITLE = 'Nightly pilot journey failed';
const RUN = 'https://github.com/example/repo/actions/runs/1';

/** A fake `gh` with these open issues (`[number, title]`); records every call. */
function fake(issues = []) {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    if (args[1] === 'list') return JSON.stringify(issues.map(([number, title]) => ({ number, title })));
    return '';
  };
  return { gh, calls, writes: () => calls.filter((a) => a[1] !== 'list') };
}

const LABEL = ['label', 'create', 'ci', '--color', 'BFD4F2', '--description', 'Opened by a failing CI run', '--force'];

// SAFETY: mutation check: removed the label create before an issue create -> this test failed
test('a failure makes sure the ci label exists, then opens one issue labelled bug and ci, naming the run and the failed specs only', () => {
  const { gh, writes } = fake();
  notify({ gh, title: TITLE, outcome: 'failure', runUrl: RUN, failed: ['a.spec.ts > one'] });
  assert.deepEqual(writes(), [
    LABEL,
    ['issue', 'create', '--title', TITLE, '--label', 'bug,ci', '--body', `Run: ${RUN}\n\n- a.spec.ts > one`],
  ]);
});

// SAFETY: mutation check: made a failure always create -> this test failed
test('a failure updates the one open issue with the same title instead of opening another', () => {
  const { gh, writes } = fake([
    [7, TITLE],
    [8, 'Test stage failed'],
  ]);
  notify({ gh, title: TITLE, outcome: 'failure', runUrl: RUN });
  assert.equal(writes().length, 1);
  assert.deepEqual(writes()[0].slice(0, 3), ['issue', 'comment', '7']);
});

// SAFETY: mutation check: removed the close call -> this test failed
test('a green run closes the open issue, and does nothing when none is open', () => {
  const open = fake([[7, TITLE]]);
  notify({ gh: open.gh, title: TITLE, outcome: 'success', runUrl: RUN });
  assert.deepEqual(
    open.writes().map((a) => a.slice(0, 3)),
    [
      ['issue', 'comment', '7'],
      ['issue', 'close', '7'],
    ],
  );
  const none = fake();
  notify({ gh: none.gh, title: TITLE, outcome: 'success', runUrl: RUN });
  assert.deepEqual(none.writes(), []);
});

// The release's test stage reports "report" when its own specs passed: only promotable, which sees every stage, closes.
test('a report neither opens nor closes the issue, and still files flaky bugs', () => {
  const { gh, writes } = fake([[7, TITLE]]);
  notify({ gh, title: TITLE, outcome: 'report', runUrl: RUN, retried: ['a.spec.ts > one'] });
  assert.deepEqual(
    writes().map((a) => a.slice(0, 3)),
    [LABEL.slice(0, 3), ['issue', 'create', '--title']],
  );
  assert.equal(writes()[1][3], 'Flaky spec: a.spec.ts > one');
});

test('a cancelled run neither opens nor closes anything', () => {
  const { gh, writes } = fake([[7, TITLE]]);
  notify({ gh, title: TITLE, outcome: 'cancelled', runUrl: RUN });
  assert.deepEqual(writes(), []);
});

test('a spec that passed only on retry is filed as a bug naming it, once', () => {
  const first = fake();
  notify({ gh: first.gh, title: TITLE, outcome: 'success', runUrl: RUN, retried: ['a.spec.ts > flaky'] });
  assert.deepEqual(first.writes()[1].slice(0, 6), [
    'issue',
    'create',
    '--title',
    'Flaky spec: a.spec.ts > flaky',
    '--label',
    'bug,ci',
  ]);
  const again = fake([[9, 'Flaky spec: a.spec.ts > flaky']]);
  notify({ gh: again.gh, title: TITLE, outcome: 'success', runUrl: RUN, retried: ['a.spec.ts > flaky'] });
  assert.deepEqual(again.writes()[0].slice(0, 3), ['issue', 'comment', '9']);
});

const spec = (title, ok, results) => ({
  title,
  ok,
  file: 'f.spec.ts',
  tests: [{ results: results.map((status) => ({ status })) }],
});

// SAFETY: mutation check: counted every spec with one result as retried -> this test failed
test("Playwright's JSON splits failed specs from the ones that passed on retry", () => {
  const report = {
    suites: [
      {
        file: 'f.spec.ts',
        specs: [
          spec('clean', true, ['passed']),
          spec('flaky', true, ['failed', 'passed']),
          spec('broken', false, ['failed', 'failed']),
        ],
      },
    ],
  };
  const read = readResults(report);
  assert.deepEqual(read, { failed: ['f.spec.ts > broken'], retried: ['f.spec.ts > flaky'] });
  assert.match(summary(read.retried), /## Passed on retry\n\n- f\.spec\.ts > flaky/);
});

// SAFETY: mutation check: read --results with argv.indexOf (returns argv[0] when absent) -> this test failed
test('--results is optional and a missing required flag is refused', () => {
  assert.equal(parseCli(['--title', TITLE, '--outcome', 'failure', '--run', RUN]).results, undefined);
  assert.equal(
    parseCli(['--title', TITLE, '--outcome', 'success', '--run', RUN, '--results', 'r.json']).results,
    'r.json',
  );
  assert.throws(() => parseCli(['--title', TITLE, '--run', RUN]), /--outcome is required/);
});

test('open issues are listed by label, not through the search index', () => {
  const { gh, calls } = fake();
  notify({ gh, title: TITLE, outcome: 'failure', runUrl: RUN });
  assert.ok(!calls[0].includes('--search'));
  assert.deepEqual(calls[0].slice(calls[0].indexOf('--limit'), calls[0].indexOf('--limit') + 2), ['--limit', '200']);
});
