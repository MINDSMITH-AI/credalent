// node --test (pr.yml): the deployed config's rules (AIV-P1-123). The sign-in project types the recruiter's password, so
// it records nothing; every project records nothing (the uploaded HTML report would carry a trace's session cookie), the sign-in never retries, and the deployed runs retry once (the flake policy in docs/runbooks/pilot-gate-run.md).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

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
