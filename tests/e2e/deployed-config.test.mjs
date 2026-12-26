// node --test (pr.yml): the deployed config's rules (AIV-P1-123). The sign-in project types the recruiter's password, so
// it records nothing; every project records nothing (the uploaded HTML report would carry a trace's session cookie), the sign-in never retries, and the deployed runs retry once (the flake policy in docs/runbooks/pilot-gate-run.md).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';

process.env.E2E_BASE_URL = 'https://example.invalid';
const { default: config } = await import('./playwright.deployed.config.ts');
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

// The deployed config's own reporters over a dummy sign-in that passes and one that fails (AIV-P1-748). No browser: the request's
// subtitle and error carry its URL as a page's do, and the steps have the title Playwright gives a fill.
// SAFETY: mutation check: removed the reporter from playwright.deployed.config.ts -> this test failed
// SAFETY: mutation check: dropped its step title, step subtitle, onStepEnd, its result errors, its attachments filter, then its
// URL query rule -> this test failed each time
test('the address and password typed at sign-in reach neither the report, results.json nor the job log', () => {
  const email = 'recruiter@example.com';
  const password = 'Dummy+(pass)/word$1';
  const dir = mkdtempSync(join(import.meta.dirname, '.deployed-report-'));
  try {
    writeFileSync(
      join(dir, 'playwright.config.ts'),
      `import config from '../playwright.deployed.config.ts';
export default { ...config, testDir: '.', projects: [{ name: 'sign-in', retries: 0 }] };`,
    );
    writeFileSync(
      join(dir, 'sign-in.spec.ts'),
      `import { test } from '@playwright/test';
const { E2E_RECRUITER_EMAIL: email = '', E2E_RECRUITER_PASSWORD: password = '' } = process.env;
const url = 'http://127.0.0.1:1/authorize?login_hint=' + encodeURIComponent(email);
for (const fails of [false, true])
  test(fails ? 'fails' : 'passes', async ({ request }) => {
    await request.get(url).catch(() => undefined);
    await test.step('Fill "' + email + '"', () => {});
    await test.step('Fill "' + password + '"', () => {
      if (fails)
        throw new Error(
          ['typed', password, 'encoded', encodeURIComponent(password), 'case', email.toUpperCase(), 'at', url].join(' '),
        );
    });
  });`,
    );
    const cli = join(import.meta.dirname, 'node_modules/@playwright/test/cli.js');
    const run = spawnSync(process.execPath, [cli, 'test', '-c', dir], {
      encoding: 'utf8',
      env: {
        ...process.env,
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
    };
    for (const [name, text] of Object.entries(outputs)) {
      for (const value of [email, password])
        for (const form of [value, encodeURIComponent(value)])
          assert.ok(!text.toLowerCase().includes(form.toLowerCase()), `${name} holds ${form}`);
      const error = 'typed <hidden> encoded <hidden> case <hidden> at http://127.0.0.1:1/authorize?<hidden>';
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
});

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
