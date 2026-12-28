import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// AIV-P1-424 (#1159): a model outage delays AI work and never loses it. The consumer reschedules whatever a worker
// handler throws as an outage, so what can lose one is a handler that catches it: every file that catches the AI
// client's errors must use the shared retry helpers, or be named here with why it need not.
const repoRoot = join(import.meta.dirname, '..', '..', '..');
const source = (file: string) => readFileSync(join(repoRoot, file), 'utf8');
const CATCHES = /\bAiUnavailable\b|\bunusable\(/;
const SHARED = /\b(?:isModelOutage|MODEL_RETRY_MS)\b|\.transient\b/;
/** A person is waiting on the page and asks again themselves; no worker job runs these. */
const ON_A_PAGE = [
  'modules/assessment/src/application/calibration.ts',
  'modules/assessment/src/application/calibrationChange.ts',
  'modules/assessment/src/application/explain.ts',
  'modules/assessment/src/application/questions.ts',
  'modules/assessment/src/application/tradeoffs.ts',
  'modules/assistant/src/application/assistant.ts',
  'modules/evidence/src/application/search.ts',
];
const EXEMPT = new Set([
  ...ON_A_PAGE,
  // Catches only an answer over the token cap, which no retry changes; an outage is thrown on to the consumer.
  'modules/evidence/src/application/codeReading.ts',
]);

const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');

describe('every AI handler goes through the shared reschedule helper', () => {
  const catching = globSync('modules/*/src/{application,composition*}{,/**/*}.ts', { cwd: repoRoot }).filter(
    (file) => !file.endsWith('.test.ts') && CATCHES.test(code(source(file))),
  );

  // SAFETY: mutation check: removed isModelOutage from the interviews composition -> this test failed
  it('a file that catches the AI errors lets an outage be retried', () => {
    expect(catching.length).toBeGreaterThan(EXEMPT.size);
    expect(catching.filter((file) => !EXEMPT.has(file) && !SHARED.test(code(source(file))))).toEqual([]);
  });

  it('names no exemption that catches nothing', () => {
    expect([...EXEMPT].filter((file) => !catching.includes(file))).toEqual([]);
  });

  // SAFETY: mutation check: dropped `scheduler` from the worker's createConsumer -> this test failed
  it('the worker gives every consumer the scheduler that reschedules', () => {
    const calls = source('apps/backend/worker/src/main.ts').match(/createConsumer\(\{[^}]*\}/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((call) => !/\bscheduler\b/.test(call))).toEqual([]);
  });

  // SAFETY: mutation check: `pause: held` dropped from createConsumer -> this test failed
  // SAFETY: mutation check: the `releaseHeld()` call dropped, commented out or made dead -> this test failed
  // SAFETY: mutation check: `pause: undefined` in createConsumer -> this test failed
  it("the worker's every consumer holds a suspended workspace's messages, and puts them back (AIV-P2-037)", () => {
    // Comments stripped, so a commented-out line counts for nothing.
    const main = code(source('apps/backend/worker/src/main.ts'));
    const calls = main.match(/createConsumer\(\{[^}]*\}/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((call) => !/\bpause: held\b/.test(call))).toEqual([]);
    expect(main).toMatch(/const held = createHeldMessages\(sideDb, now\);/);
    // Each release under a message id of its own.
    expect(main).toMatch(/held\.releaseAll\([^;]*releaseSender\(scheduler, now\),/);
    // The release is the first thing the minute's pass does, with nothing between that could skip it.
    expect(main).toMatch(
      /if \(now\(\)\.getTime\(\) - notifiedAt >= NOTIFY_EVERY_MS\) \{\s*notifiedAt = now\(\)\.getTime\(\);\s*try \{\s*const released = await releaseHeld\(\);/,
    );
  });
});
