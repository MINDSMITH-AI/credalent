import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// AGENTS.md 2.8 (AIV-P1-729): every spec file has its measured seconds, so the shards stay balanced and the suite's size
// is seen in review, and the whole suite's test time has a ceiling.
// shortcut: 25 minutes, the rebuilt suite's measured 23 plus room for a few features, not the 15 the rulebook aims at:
// `next dev` renders each page about twice as slowly as a build (measured, AIV-P1-729). Lower it to 15 when the suite
// runs on a production build (AIV-P1-730).
const timings = JSON.parse(readFileSync(new URL('shard-timings.json', import.meta.url), 'utf8'));
const specs = readdirSync(new URL('src', import.meta.url)).filter((file) => file.endsWith('.spec.ts'));

test('every spec file has a timing, and no timing is left for a deleted spec', () => {
  assert.deepEqual(Object.keys(timings).toSorted(), specs.toSorted());
});

test('the suite stays under 25 minutes of test time', () => {
  const seconds = Object.values(timings).reduce((sum, n) => sum + n, 0);
  assert.ok(seconds <= 1500, `${seconds} s of end-to-end tests: move tests down a layer (AGENTS.md 2.8)`);
});
