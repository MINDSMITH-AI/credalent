import type { Db } from '@credalent/db';
import { describe, expect, it } from 'vitest';
import { createLiveness, MAX_LOOP_LAG_MS, MAX_POOL_STALL_MS } from './liveness.ts';

// AIV-P1-422: liveness fails on a blocked event loop and on a wedged consumer pool. Synthetic: no data involved.
const pool = {} as Db;
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('worker liveness', () => {
  it('is alive while the loop beats and the pool answers', () => {
    let at = 0;
    const live = createLiveness({ now: () => at, pool, reachable: async () => true });
    at = MAX_LOOP_LAG_MS - 1;
    expect(live.failing()).toEqual([]);
  });

  // SAFETY: mutation check: dropped the lag comparison from createLiveness.failing -> this test failed
  it('fails when the event loop was blocked for 30 seconds', () => {
    let at = 0;
    const live = createLiveness({ now: () => at, pool, reachable: async () => true });
    at = MAX_LOOP_LAG_MS + 1;
    expect(live.failing()).toEqual(['event-loop']);
    live.beat();
    expect(live.failing()).toEqual([]);
  });

  // SAFETY: mutation check: dropped the pool comparison from createLiveness.failing -> this test failed
  it('fails when the consumer pool has answered nothing for 5 minutes', () => {
    let at = 0;
    const live = createLiveness({ now: () => at, pool, reachable: async () => false });
    at = MAX_POOL_STALL_MS + 1;
    live.beat();
    expect(live.failing()).toEqual(['consumer-pool']);
  });

  // SAFETY: mutation check: never recorded a late answer (dropped `answeredAt = opts.now()`) -> this test failed
  it('a full pool that answers late is back-pressure, not a reason to restart (AIV-P1-552)', async () => {
    let at = 0;
    const waiting: ((ok: boolean) => void)[] = [];
    const live = createLiveness({ now: () => at, pool, reachable: () => new Promise((ok) => waiting.push(ok)) });
    live.failing();
    at = MAX_POOL_STALL_MS - 1;
    waiting[0]?.(true);
    await settled();
    at = MAX_POOL_STALL_MS + 60_000;
    live.beat();
    expect(live.failing()).toEqual([]);
  });
});
