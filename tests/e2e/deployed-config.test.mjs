// node --test (pr.yml): the deployed config's rules (AIV-P1-123). The sign-in project types the recruiter's password, so
// it records nothing; the deployed runs retry once (the flake policy in tests/e2e/README.md).
import assert from 'node:assert/strict';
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

test('the deployed runs retry once and every signed-in project depends on the sign-in', () => {
  assert.equal(config.retries, 1);
  for (const name of ['journeys', 'stage', 'nightly']) assert.deepEqual(project(name)?.dependencies, ['sign-in'], name);
});
