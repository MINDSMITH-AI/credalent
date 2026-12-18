import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { oneColumnCv } from './cvFixtures.ts';
import { DocumentUnreadable as CvUnreadable } from '@credalent/documents';
import { checkInThread } from './cvThread.ts';

/** A worker that never answers: it counts into shared memory for as long as it lives. */
const runaway = (ticks: Int32Array) => () =>
  new Worker('const t = require("node:worker_threads").workerData; for (;;) Atomics.add(t, 0, 1);', {
    eval: true,
    workerData: ticks,
  });
/** One that fills memory outside the JavaScript heap, as an inflating stream does, then spins. */
const hog = () =>
  new Worker('const a = []; while (a.length < 10) a.push(new Uint8Array(64 << 20).fill(1)); for (;;);', { eval: true });
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('the CV read in its own thread (AIV-P3-010)', () => {
  it('answers a CV from the real worker', async () => {
    expect((await checkInThread(oneColumnCv())).passed).toBe(4);
  });

  // SAFETY: mutation check: removed worker.terminate() -> this test failed
  it('terminates a runaway parse at the time limit', async () => {
    const ticks = new Int32Array(new SharedArrayBuffer(4));
    await expect(checkInThread(new Uint8Array(), undefined, runaway(ticks), 500)).rejects.toThrow(CvUnreadable);
    const stopped = Atomics.load(ticks, 0);
    expect(stopped).toBeGreaterThan(0);
    await later(100);
    expect(Atomics.load(ticks, 0)).toBe(stopped);
  });

  // SAFETY: mutation check: removed the memory watch -> this test failed
  it('terminates one that takes too much memory, well before the time limit', async () => {
    await expect(checkInThread(new Uint8Array(), undefined, hog, 60_000)).rejects.toThrow(CvUnreadable);
  }, 20_000);
});
