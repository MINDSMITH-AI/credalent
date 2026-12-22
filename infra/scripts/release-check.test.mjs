// node --test infra/scripts (pr.yml): the pilot deploys only what the test stage passed, byte for byte (AIV-P1-122).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedApp, onMain, releaseDigests, testedRun } from './release-check.mjs';

const sha = 'c'.repeat(40);
const promote = 'release: promote';
const hash = (n) => `sha256:${String(n).repeat(64)}`;
const image = (app, n) => `ghcr.io/mindsmith-ai/credalent/${app}@${hash(n)}`;
const release = {
  commit: sha,
  images: {
    web: image('web', 1),
    migrate: image('migrate', 2),
    worker: image('worker', 3),
    'ai-service': image('ai-service', 4),
  },
};
const registry = (over = {}) => ({ web: hash(1), migrate: hash(2), worker: hash(3), 'ai-service': hash(4), ...over });

test('identical digests pass', () => {
  assert.equal(changedApp(releaseDigests(release, sha), registry()), undefined);
});

// SAFETY: mutation check: removed the digest comparison from changedApp -> this test failed
test('a swapped image is named and refused', () => {
  assert.equal(changedApp(releaseDigests(release, sha), registry({ worker: hash(9) })), 'worker');
});

test('an image missing from the registry is refused', () => {
  assert.equal(changedApp(releaseDigests(release, sha), registry({ 'ai-service': '' })), 'ai-service');
});

// SAFETY: mutation check: releaseDigests returned the images without checking commit or form -> this test failed
test('a release.json for another commit, or with an unpinned image, is refused', () => {
  assert.throws(() => releaseDigests(release, 'd'.repeat(40)), /^Error: release\.json is not for d{40}: not deployed$/);
  const tagged = { ...release, images: { ...release.images, web: `ghcr.io/mindsmith-ai/credalent/web:${sha}` } };
  assert.throws(() => releaseDigests(tagged, sha), /release\.json pins no web digest: not deployed/);
  const elsewhere = {
    ...release,
    images: { ...release.images, worker: `ghcr.io/someone/credalent/worker@${hash(3)}` },
  };
  assert.throws(() => releaseDigests(elsewhere, sha), /pins no worker digest/);
  const { migrate: _, ...missing } = release.images;
  assert.throws(() => releaseDigests({ ...release, images: missing }, sha), /pins no migrate digest/);
});

// AIV-P1-419 (CodeQL js/incomplete-string-escaping-or-encoding): the registry prefix is compared as text, not a pattern.
// SAFETY: mutation check: the prefix check dropped from releaseDigests -> the other-registry case failed
test('a look-alike registry or a digest with trailing text is refused', () => {
  for (const bad of [`ghcrXio/mindsmith-ai/credalent/web@${hash(1)}`, `${image('web', 1)}\n`, `${image('web', 1)}x`])
    assert.throws(
      () => releaseDigests({ ...release, images: { ...release.images, web: bad } }, sha),
      /pins no web digest/,
    );
});

// SAFETY: mutation check: removed the conclusion === 'success' check from testedRun -> this test failed
test('refuses anything test did not pass', () => {
  const runs = [
    { title: promote, sha: 'c2', conclusion: 'failure', id: 2 },
    { title: promote, sha: 'c3', conclusion: '', id: 3 },
    { title: promote, sha: 'c1', conclusion: 'success', id: 1 },
  ];
  assert.throws(() => testedRun(runs, 'c2'), /^Error: no successful test stage for c2: not deployed$/);
  assert.throws(() => testedRun(runs, 'c3'), /no successful test stage for c3: not deployed/);
  assert.throws(() => testedRun([], undefined), /no successful test stage for any commit: not deployed/);
});

// SAFETY: mutation check: testedRun read every run instead of each commit's newest -> this test failed
test("a commit's newest run decides", () => {
  const runs = [
    { title: promote, sha: 'c7', conclusion: 'failure', id: 72 },
    { title: promote, sha: 'c7', conclusion: 'success', id: 71 },
    { title: promote, sha: 'c6', conclusion: 'success', id: 61 },
  ];
  assert.throws(() => testedRun(runs, 'c7'), /no successful test stage for c7: not deployed/);
  assert.deepEqual(testedRun(runs), { title: promote, sha: 'c6', conclusion: 'success', id: 61 });
});

test('picks the newest passed commit and its run, or the one asked for', () => {
  const runs = [
    { title: promote, sha: 'c3', conclusion: 'failure', id: 3 },
    { title: promote, sha: 'c2', conclusion: 'success', id: 2 },
    { title: promote, sha: 'c1', conclusion: 'success', id: 1 },
  ];
  assert.equal(testedRun(runs).id, 2);
  assert.equal(testedRun(runs, 'c1').id, 1);
});

// AIV-P1-721: a dev-only release concludes success without deploying test.
// SAFETY: mutation check: removed the title filter from testedRun -> this test failed
test('a dev-only release is never promotable, and does not hide an older promote run', () => {
  const dev = { title: 'release: dev', sha: 'c9', conclusion: 'success', id: 9 };
  assert.throws(() => testedRun([dev], 'c9'), /no successful test stage for c9: not deployed/);
  const promoted = { title: promote, sha: 'c9', conclusion: 'success', id: 8 };
  assert.equal(testedRun([dev, promoted]).id, 8);
});

// SAFETY: mutation check: onMain accepted any compare status -> this test failed
test('a commit that is not on main is refused', () => {
  assert.doesNotThrow(() => onMain(sha, 'ahead'));
  assert.doesNotThrow(() => onMain(sha, 'identical'));
  assert.throws(() => onMain(sha, 'diverged'), new RegExp(`^Error: ${sha} is not on main: not deployed$`));
  assert.throws(() => onMain(sha, 'behind'), /is not on main/);
});
