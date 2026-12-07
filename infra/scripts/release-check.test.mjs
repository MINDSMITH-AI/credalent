// node --test infra/scripts (pr.yml): the pilot deploys only what the test stage passed, byte for byte (AIV-P1-122).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedApp, testedSha } from './release-check.mjs';

const hash = (n) => `sha256:${String(n).repeat(64)}`;
const image = (app, n) => `ghcr.io/mindsmith-ai/credalent/${app}@${hash(n)}`;
const release = {
  commit: 'c1',
  images: {
    web: image('web', 1),
    migrate: image('migrate', 2),
    worker: image('worker', 3),
    'ai-service': image('ai-service', 4),
  },
};
const registry = (over = {}) => ({ web: hash(1), migrate: hash(2), worker: hash(3), 'ai-service': hash(4), ...over });

test('identical digests pass', () => {
  assert.equal(changedApp(release, registry()), undefined);
});

// SAFETY: mutation check: removed the digest comparison from changedApp -> this test failed
test('a swapped image is named and refused', () => {
  assert.equal(changedApp(release, registry({ worker: hash(9) })), 'worker');
});

test('an image missing from the registry is refused', () => {
  assert.equal(changedApp(release, registry({ 'ai-service': undefined })), 'ai-service');
});

// SAFETY: mutation check: removed the state === 'success' check from testedSha -> this test failed
test('refuses anything test did not pass', () => {
  const deployments = [
    { sha: 'c2', state: 'failure' },
    { sha: 'c3', state: 'in_progress' },
    { sha: 'c1', state: 'success' },
  ];
  assert.throws(() => testedSha(deployments, 'c2'), /^Error: no successful test stage for c2: not deployed$/);
  assert.throws(() => testedSha(deployments, 'c3'), /no successful test stage for c3: not deployed/);
  assert.throws(() => testedSha([], undefined), /no successful test stage for any commit: not deployed/);
});

test('picks the newest passed commit, or the one asked for', () => {
  const deployments = [
    { sha: 'c3', state: 'failure' },
    { sha: 'c2', state: 'success' },
    { sha: 'c1', state: 'success' },
  ];
  assert.equal(testedSha(deployments), 'c2');
  assert.equal(testedSha(deployments, 'c1'), 'c1');
});
