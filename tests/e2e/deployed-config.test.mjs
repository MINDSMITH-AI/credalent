// node --test (pr.yml): the deployed config's rules (AIV-P1-123). The sign-in project types the recruiter's password, so
// it records nothing; every project records nothing (the uploaded HTML report would carry a trace's session cookie), the sign-in never retries, and the deployed runs retry once (the flake policy in docs/runbooks/pilot-gate-run.md).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { strFromU8, unzipSync } from 'fflate';

process.env.E2E_BASE_URL = 'https://example.invalid';
const { default: config } = await import('./playwright.deployed.config.ts');
const { default: HideSignInValues } = await import('./hide-sign-in-values.ts');
const project = (name) => config.projects?.find((p) => p.name === name);

// SAFETY: mutation check: set trace to 'on' in the sign-in project -> this test failed
test('the sign-in project records no trace, screenshot or video', () => {
  assert.deepEqual(
    ['trace', 'screenshot', 'video'].map((key) => project('sign-in')?.use?.[key]),
    ['off', 'off', 'off'],
  );
});

// SAFETY: mutation check: set trace to 'on' at the top level of the config's use -> this test failed
test('no recording is switched on for every project, so none reaches the sign-in page by default', () => {
  assert.equal(config.use?.trace, undefined);
  assert.equal(config.use?.video, undefined);
});

// SAFETY: mutation check: set trace to 'retain-on-failure' in the signed-in projects' shared use -> this test failed
test('no project records a trace, screenshot or video, so none reaches the uploaded report', () => {
  for (const p of config.projects ?? [])
    assert.deepEqual(
      ['trace', 'screenshot', 'video'].map((key) => p.use?.[key]),
      ['off', 'off', 'off'],
      p.name,
    );
});

// SAFETY: mutation check: removed the snapshot delete from release.yml -> this test failed
test('every workflow that uploads a deployed report first deletes its page snapshots', () => {
  for (const file of ['release.yml', 'nightly-journey.yml', 'dev-journeys.yml']) {
    const yml = readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8');
    const drop = yml.indexOf('rm -f tests/e2e/playwright-report/data/*.md');
    assert.ok(drop > 0 && drop < yml.indexOf('path: tests/e2e/playwright-report'), file);
  }
});

// SAFETY: mutation check: moved the reporter to last -> this test failed
test('the reporter that hides the sign-in values is the first one', () => {
  assert.match(config.reporter?.[0]?.[0] ?? '', /hide-sign-in-values\.ts$/);
});

// SAFETY: mutation check: made the URL query required again -> this test failed (35 s)
test('a long run of addresses without a query is read in linear time', () => {
  const message = 'http://'.repeat(100_000);
  const started = performance.now();
  new HideSignInValues().onError({ message });
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 5_000, `took ${Math.round(elapsed)} ms`);
});

/** Without colour codes and backslashes, so a coloured or escaped value is found too. */
const plain = (text) => stripVTControlCharacters(text.replaceAll('\\u001b', '\u001b')).replaceAll('\\', '');

// The deployed config's own reporters over a dummy sign-in that passes and one that fails (AIV-P1-748). No browser: the request's
// subtitle and error carry its URL as a page's do, and the steps have the title Playwright gives a fill.
// SAFETY: mutation check: removed the reporter from playwright.deployed.config.ts -> this test failed
// SAFETY: mutation check: dropped its step title, step subtitle, onStepEnd, its result errors, its attachments filter, then its
// URL query rule -> this test failed each time
// SAFETY: mutation check: dropped the colour codes, the JSON-escaped form, the subtitle's query rule, the step params, then made the
// subtitle rule match any "?" -> this test failed each time
// SAFETY: mutation check: removed captureGitInfo from the config, then only its diff setting (both in a depth-1 clone, as in CI),
// then allowed only one colour parameter -> this test failed each time
const typedNowhere = (colour) => {
  const email = 'recruiter@example.com';
  const password = 'Dummy+"(pass)/word$1';
  const dir = mkdtempSync(join(import.meta.dirname, '.deployed-report-'));
  try {
    writeFileSync(
      join(dir, 'playwright.config.ts'),
      `import config from '../playwright.deployed.config.ts';
// The blob reporter is not deployed: it writes each step's params as it is handed them.
const reporter = [...config.reporter, ['blob', { outputFile: 'blob.zip' }]];
export default { ...config, reporter, testDir: '.', projects: [{ name: 'sign-in', retries: 0 }] };`,
    );
    writeFileSync(
      join(dir, 'sign-in.spec.ts'),
      `import { expect, test } from '@playwright/test';
const { E2E_RECRUITER_EMAIL: email = '', E2E_RECRUITER_PASSWORD: password = '' } = process.env;
const url = 'http://127.0.0.1:1/authorize?login_' + 'hint=' + encodeURIComponent(email);
const long = url.replace('login', 'state=' + 'x'.repeat(145) + '&login');
const split = email.slice(0, 7) + '\\u001b[7m' + email.slice(7) + '\\u001b[27m';
const styled = email.slice(0, 3) + '\\u001b[1;31m' + email.slice(3) + '\\u001b[0m';
const escaped = JSON.stringify(password).slice(1, -1);
for (const fails of [false, true])
  test(fails ? 'fails' : 'passes', async ({ request }) => {
    await request.get(url).catch(() => undefined);
    await request.get(long).catch(() => undefined);
    await test.step('Is it kept? yes', () => {}, { subtitle: "getByText('a/b?c')", params: { value: password } });
    await test.step('Fill "' + email + '"', () => {});
    await test.step('Fill "' + password + '"', () => {
      if (!fails) return;
      expect.soft(email).toBe('recruitXr@example.com'); // with colours on, codes stand inside the address
      throw new Error(
          ['typed', password, 'encoded', encodeURIComponent(password), 'case', email.toUpperCase(), 'at', url]
            .concat(['split', split, 'styled', styled, 'escaped', escaped, 'kept? yes'])
            .join(' '),
        );
    });
  });`,
    );
    // As on a pull request in GitHub Actions, where Playwright would add the last commit and the diff to the report.
    // The base is git's empty tree: a depth-1 clone, as in CI, has no parent commit to compare with.
    const base = { sha: '4b825dc642cb6eb9a060e54bf8d69288fbee4904' };
    writeFileSync(join(dir, 'event.json'), JSON.stringify({ pull_request: { base } }));
    const cli = join(import.meta.dirname, 'node_modules/@playwright/test/cli.js');
    const run = spawnSync(process.execPath, [cli, 'test', '-c', dir], {
      encoding: 'utf8',
      env: {
        ...process.env,
        FORCE_COLOR: colour,
        CI: 'true',
        GITHUB_ACTIONS: 'true',
        GITHUB_EVENT_PATH: join(dir, 'event.json'),
        GITHUB_SHA: 'abc123',
        E2E_RECRUITER_EMAIL: email,
        E2E_RECRUITER_PASSWORD: password,
        PLAYWRIGHT_HTML_OUTPUT_DIR: join(dir, 'playwright-report'),
      },
    });
    // The report's data is a zip inside index.html, which a search of the page's text would miss.
    const html = readFileSync(join(dir, 'playwright-report/index.html'), 'utf8');
    const zip = /data:application\/zip;base64,([^<"]+)/.exec(html)?.[1] ?? '';
    const files = Object.values(unzipSync(Buffer.from(zip, 'base64'))).map((file) => strFromU8(file));
    const outputs = {
      'job log': run.stdout + run.stderr,
      'results.json': readFileSync(join(dir, 'results.json'), 'utf8'),
      report: [html, ...files].join('\n'),
      'blob report': strFromU8(unzipSync(readFileSync(join(dir, 'blob.zip')))['report.jsonl']),
    };
    const { metadata } = JSON.parse(outputs['results.json']).config;
    assert.equal(metadata.ci?.commitHash, 'abc123');
    for (const { metadata: held } of [{ metadata }, ...files.map((file) => JSON.parse(file))])
      for (const key of ['gitCommit', 'gitDiff']) assert.ok(!held?.[key], `the report holds ${key}`);
    for (const [name, output] of Object.entries(outputs)) {
      const text = plain(output);
      for (const form of [email, password, encodeURIComponent(email), encodeURIComponent(password), 'login_hint='])
        assert.ok(!text.toLowerCase().includes(form.toLowerCase()), `${name} holds ${form}`);
      const error =
        'typed <hidden> encoded <hidden> case <hidden> at http://127.0.0.1:1/authorize?<hidden> ' +
        'split <hidden> styled <hidden> escaped <hidden> kept? yes';
      assert.ok(text.includes(error), `${name} does not show the error with its values hidden`);
    }
    assert.ok(!existsSync(join(dir, 'playwright-report/data')), 'the report holds a page snapshot');
    // Still readable: both runs list their steps, and the failed step is marked.
    const tests = files.flatMap((file) => JSON.parse(file).tests ?? []);
    const steps = (title) =>
      tests
        .find((t) => t.title === title && t.results[0].steps)
        ?.results[0].steps.filter((step) => step.title.startsWith('Fill'))
        .map((step) => [step.title, Boolean(step.error)]);
    // Only a page's query goes: a "?" in a title or a locator stays.
    const named = tests.flatMap((t) => t.results[0].steps ?? []).map((step) => `${step.title} | ${step.subtitle}`);
    for (const kept of ["Is it kept? yes | getByText('a/b?c')", 'GET | 127.0.0.1:1/authorize?<hidden>'])
      assert.ok(named.includes(kept), `the report lost ${kept}: ${named}`);
    const fill = 'Fill "<hidden>"';
    assert.deepEqual(steps('passes'), [
      [fill, false],
      [fill, false],
    ]);
    assert.deepEqual(steps('fails'), [
      [fill, false],
      [fill, true],
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
// Colours are set for the run itself, so a terminal and CI test the same thing.
for (const [name, colour] of [
  ['off', '0'],
  ['on', '1'],
])
  test(`the address and password typed at sign-in reach neither the report, results.json nor the job log, colours ${name}`, () =>
    typedNowhere(colour));

// SAFETY: mutation check: dropped full-e2e from promotable's needs -> this test failed
test('a release is promotable only when the full suite passed, and dev does not wait for it', () => {
  const yml = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
  const needs = (job) => new RegExp(`\\n  ${job}:\\n(?:    .*\\n)*?    needs: (.+)\\n`).exec(yml)?.[1];
  assert.match(needs('promotable') ?? '', /full-e2e/);
  assert.equal(needs('images'), 'gate');
});

test('a wrong password costs one sign-in attempt', () => {
  assert.equal(project('sign-in')?.retries, 0);
});

test('the deployed runs retry once and every signed-in project depends on the sign-in', () => {
  assert.equal(config.retries, 1);
  for (const name of ['journeys', 'stage', 'nightly']) assert.deepEqual(project(name)?.dependencies, ['sign-in'], name);
});
