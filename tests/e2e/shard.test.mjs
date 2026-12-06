import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assign, weigh } from './shard.mjs';

const weights = [
  ['a', 9],
  ['b', 5],
  ['c', 4],
  ['d', 4],
  ['e', 3],
  ['f', 1],
];

test('every file lands in exactly one shard', () => {
  const files = assign(weights, 3)
    .flatMap((s) => s.files)
    .toSorted();
  assert.deepEqual(files, ['a', 'b', 'c', 'd', 'e', 'f']);
});

test('the load is balanced: 26 over 3 shards, the heaviest being the largest file', () => {
  const loads = assign(weights, 3).map((s) => s.load);
  assert.equal(Math.max(...loads), 9);
  assert.equal(
    loads.reduce((a, b) => a + b),
    26,
  );
});

test('the same input gives the same shards, whatever its order', () => {
  assert.deepEqual(assign(weights, 4), assign(weights.toReversed(), 4));
});

test('a file with no timing weighs its test count times the average seconds per test', () => {
  const weighed = new Map(
    weigh(
      { a: 10, b: 30 },
      new Map([
        ['a', 1],
        ['b', 3],
        ['new', 2],
      ]),
    ),
  );
  assert.equal(weighed.get('new'), 20); // (10 + 30) s over 4 timed tests is 10 s a test
  assert.equal(weighed.get('a'), 10);
});

test('a timing for a deleted file is ignored, and nothing timed gives 7 s a test', () => {
  assert.deepEqual(weigh({ gone: 99 }, new Map([['x', 2]])), [['x', 14]]);
});
