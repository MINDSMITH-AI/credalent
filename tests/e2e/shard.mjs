// Picks the gallery spec files for one CI shard, balanced by measured duration (AIV-P1-300). Playwright's own --shard
// splits by test count, which left the slowest shard twice the fastest. Usage: node shard.mjs <index> <total>; prints
// one anchored file filter per line, for `pnpm e2e --project=gallery $(node shard.mjs 3 4)`.
// shortcut: shard-timings.json is refreshed by hand from a CI run's e2e-timings artifacts; a new spec file weighs its
// test count times the average seconds per test until it is added. Refresh when the slowest gallery shard passes 25 minutes.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Longest-first greedy: each file goes to the lightest shard so far. Files are one unit; a file is never split. */
export function assign(weights, total) {
  const shards = Array.from({ length: total }, () => ({ load: 0, files: [] }));
  for (const [file, weight] of weights.toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    const lightest = shards.reduce((a, b) => (b.load < a.load ? b : a));
    lightest.load += weight;
    lightest.files.push(file);
  }
  return shards;
}

/**
 * Seconds per spec file: its measured time, or for a file with no timing its test count times the average seconds per
 * test of the timed files that still exist (a timing for a deleted file is ignored). 7 s per test when nothing is timed.
 */
export function weigh(timings, counts) {
  const known = Object.entries(timings).filter(([file]) => counts.has(file));
  const tests = known.reduce((sum, [file]) => sum + counts.get(file), 0);
  const perTest = tests > 0 ? known.reduce((sum, [, seconds]) => sum + seconds, 0) / tests : 7;
  return [...counts].map(([file, n]) => [file, timings[file] ?? n * perTest]);
}

/** Test count per spec file of the gallery project, from Playwright's own list (no server, no database). */
function listGallery() {
  // The binary directly: `pnpm exec` prints a "Scope:" line before the JSON.
  const json = execFileSync(
    './node_modules/.bin/playwright',
    ['test', '--list', '--project=gallery', '--reporter=json'],
    {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const counts = new Map();
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) counts.set(spec.file, (counts.get(spec.file) ?? 0) + spec.tests.length);
    (suite.suites ?? []).forEach(walk);
  };
  JSON.parse(json).suites.forEach(walk);
  return counts;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [index, total] = process.argv.slice(2).map(Number);
  if (!Number.isInteger(index) || !Number.isInteger(total) || index < 1 || index > total) {
    throw new Error('usage: node shard.mjs <index> <total>');
  }
  const timings = JSON.parse(readFileSync(new URL('shard-timings.json', import.meta.url), 'utf8'));
  const weights = weigh(timings, listGallery());
  for (const file of assign(weights, total)[index - 1].files.toSorted()) {
    process.stdout.write(`src/${file.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}$\n`);
  }
}
