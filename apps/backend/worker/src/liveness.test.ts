import type { Db } from '@credalent/db';
import { describe, expect, it } from 'vitest';
import { createLiveness, MAX_LOOP_LAG_MS } from './liveness.ts';

// AIV-P1-422: liveness fails on a blocked event loop and on an exhausted consumer pool. Synthetic: no data involved.
const pool = {} as Db;

describe('worker liveness', () => {
  it('is alive while the loop beats and the pool answers', async () => {
    let at = 0;
    const live = createLiveness({ now: () => at, pool, reachable: async () => true });
    at = MAX_LOOP_LAG_MS - 1;
    expect(await live.failing()).toEqual([]);
  });

  // SAFETY: mutation check: dropped the lag comparison from createLiveness.failing -> this test failed
  it('fails when the event loop was blocked for 30 seconds', async () => {
    let at = 0;
    const live = createLiveness({ now: () => at, pool, reachable: async () => true });
    at = MAX_LOOP_LAG_MS + 1;
    expect(await live.failing()).toEqual(['event-loop']);
    live.beat();
    expect(await live.failing()).toEqual([]);
  });

  // SAFETY: mutation check: dropped the pool probe from createLiveness.failing -> this test failed
  it('fails when the consumer pool does not answer', async () => {
    const live = createLiveness({ now: () => 0, pool, reachable: async () => false });
    expect(await live.failing()).toEqual(['consumer-pool']);
  });
});
