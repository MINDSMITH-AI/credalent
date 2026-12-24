// node --test infra/scripts (pr.yml): where each workflow job runs, and what a release must pass before test moves (AIV-P1-721).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const workflow = (name) => readFileSync(join(root, '.github/workflows', `${name}.yml`), 'utf8');
/** The text of each job, by name: a job starts at a two-space key under "jobs:". */
const jobs = (name) => {
  const [, body] = workflow(name).split(/^jobs:\n/m);
  return Object.fromEntries(
    body
      .split(/^(?= {2}[\w-]+:\n)/m)
      .filter((block) => /^ {2}[\w-]+:\n/.test(block))
      .map((block) => [/^ {2}([\w-]+):/.exec(block)[1], block]),
  );
};
const ours = "runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}";

test('the checks and browser suites run on the runner CI_RUNNER names', () => {
  for (const name of ['pr', 'e2e', 'e2e-full'])
    for (const [job, text] of Object.entries(jobs(name)))
      assert.ok(text.includes(ours) || /\n {4}uses: /.test(text), `${name}.yml ${job}`);
  assert.ok(jobs('ai-eval')['ai-eval'].includes(ours));
});

// SAFETY: mutation check: set deploy.yml's job to runs-on: self-hosted -> this test failed
test('no job that signs in to Azure or holds a sign-in secret can run on our runner', () => {
  for (const name of ['release', 'deploy', 'deploy-pilot', 'nightly-journey', 'dev-journeys'])
    for (const line of workflow(name).match(/^ *runs-on:.*$/gm))
      assert.equal(line.trim(), 'runs-on: ubuntu-latest', name);
  assert.ok(jobs('ai-eval')['ai-eval-live'].includes('runs-on: ubuntu-latest'));
});

test('the slow pull request jobs wait for the cheap ones, and "web" still requires them', () => {
  const pr = jobs('pr');
  for (const job of ['integration', 'web-vitals', 'images'])
    assert.ok(pr[job].includes('needs: [changes, lint, typecheck, unit]'), job);
  assert.ok(pr.web.includes('needs: [changes, lint, typecheck, unit, infra, integration, web-vitals]'));
});

// SAFETY: mutation check: removed full-e2e from deploy-test's needs -> this test failed
test('test is deployed only on promotion, after dev and the full e2e suite', () => {
  const release = jobs('release');
  assert.ok(release['deploy-test'].includes('needs: [images, deploy-dev, full-e2e]\n    if: inputs.promote\n'));
  assert.ok(release['full-e2e'].includes('if: inputs.promote\n'));
  assert.ok(release['test-stage'].includes('needs: [images, deploy-test]'));
  assert.ok(release.promotable.includes('if: always() && inputs.promote\n'));
  // release-check.mjs tells a promote run by this name.
  assert.ok(workflow('release').includes(`run-name: "\${{ inputs.promote && 'release: promote' || 'release: dev' }}"`));
});

// SAFETY: mutation check: removed the isPrivate check from ci-runner.sh -> this test failed
test('the setup script registers no runner while the repository is public', () => {
  const bin = mkdtempSync(join(tmpdir(), 'ci-runner-'));
  const log = join(bin, 'gh.log');
  writeFileSync(join(bin, 'colima'), '#!/bin/sh\nexit 0\n');
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\necho "$*" >> ${log}\ncase "$*" in *isPrivate*) echo false ;; esac\n`);
  for (const stub of ['colima', 'gh']) chmodSync(join(bin, stub), 0o755);
  const run = spawnSync('sh', [join(root, 'infra/scripts/ci-runner.sh'), '1'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /is public: runner not registered/);
  assert.ok(!readFileSync(log, 'utf8').includes('registration-token'));
});

/** The `colima start` line ci-runner.sh issues for a stopped VM: a new one, or one saved with `memory` GB. */
function started(memory) {
  const home = mkdtempSync(join(tmpdir(), 'ci-runner-home-'));
  const log = join(home, 'colima.log');
  if (memory) {
    mkdirSync(join(home, '.colima', 'ci-1'), { recursive: true });
    writeFileSync(join(home, '.colima', 'ci-1', 'colima.yaml'), `cpu: 4\nmemory: ${memory}\nmounts: []\n`);
  }
  // A stopped VM: `status` fails, everything else answers.
  writeFileSync(join(home, 'colima'), `#!/bin/sh\necho "$*" >> ${log}\n[ "$1" = status ] && exit 1\nexit 0\n`);
  writeFileSync(join(home, 'gh'), '#!/bin/sh\ncase "$*" in *isPrivate*) echo false ;; esac\n');
  for (const stub of ['colima', 'gh']) chmodSync(join(home, stub), 0o755);
  spawnSync('sh', [join(root, 'infra/scripts/ci-runner.sh'), '1'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}` },
  });
  const line = readFileSync(log, 'utf8')
    .split('\n')
    .find((each) => each.startsWith('start'));
  rmSync(home, { recursive: true });
  return line;
}

// The browser job needs 16 GB: at 10 it was killed for memory (exit 137) on 24 Dec 2026 (AIV-P1-738).
// mutation check: put the unconditional `--memory 10` start back in ci-runner.sh -> this test failed
// SAFETY: mutation check: dropped --mount none from the start line -> this test failed (a saved mount would reach the runner)
test('the setup script gives a VM at least 16 GB, never less than it has, and no folder of the Mac', () => {
  assert.equal(started(), 'start -p ci-1 --cpus 4 --memory 16 --disk 100 --mount none --activate=false');
  assert.equal(started(10), 'start -p ci-1 --memory 16 --mount none --activate=false');
  for (const kept of [16, 20]) assert.equal(started(kept), 'start -p ci-1 --mount none --activate=false');
});
