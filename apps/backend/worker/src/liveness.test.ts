import type { Db } from '@credalent/db';
import { describe, expect, it } from 'vitest';
import { createLiveness, MAX_LOOP_LAG_MS, MAX_POOL_STALL_MS } from './liveness.ts';

// AIV-P1-422: liveness fails on a blocked event loop and on a wedged pool. Synthetic: no data involved.
const [main, side] = [{} as Db, {} as Db];
const pools = [main, side];
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('worker liveness', () => {
  it('is alive while the loop beats and the pool answers', () => {
    let at = 0;
    const live = createLiveness({ now: () => at, pools, reachable: async () => true });
    at = MAX_LOOP_LAG_MS - 1;
    expect(live.failing()).toEqual([]);
  });

  // SAFETY: mutation check: dropped the lag comparison from createLiveness.failing -> this test failed
  it('fails when the event loop was blocked for 30 seconds', () => {
    let at = 0;
    const live = createLiveness({ now: () => at, pools, reachable: async () => true });
    at = MAX_LOOP_LAG_MS + 1;
    expect(live.failing()).toEqual(['event-loop']);
    live.beat();
    expect(live.failing()).toEqual([]);
  });

  // SAFETY: mutation check: dropped the pool comparison from createLiveness.failing -> this test failed (both rows)
  // SAFETY: mutation check: probed only the first pool -> this test failed (the side pool's row)
  it.each([
    ['main', main],
    ['side', side],
  ])('fails when the %s pool has answered nothing for 5 minutes', async (_name, stuck) => {
    let at = 0;
    const live = createLiveness({ now: () => at, pools, reachable: async (db) => db !== stuck });
    at = MAX_POOL_STALL_MS - 1;
    live.failing();
    await settled();
    at = MAX_POOL_STALL_MS + 1;
    live.beat();
    expect(live.failing()).toEqual(['consumer-pool']);
  });

  // SAFETY: mutation check: never recorded a late answer (dropped `answeredAt = opts.now()`) -> this test failed
  it('a full pool that answers late is back-pressure, not a reason to restart (AIV-P1-552)', async () => {
    let at = 0;
    const waiting: ((ok: boolean) => void)[] = [];
    const live = createLiveness({ now: () => at, pools, reachable: () => new Promise((ok) => waiting.push(ok)) });
    live.failing();
    at = MAX_POOL_STALL_MS - 1;
    for (const answer of waiting) answer(true);
    await settled();
    at = MAX_POOL_STALL_MS + 60_000;
    live.beat();
    expect(live.failing()).toEqual([]);
  });
});

describe('worker liveness, outbox (AIV-P1-706)', () => {
  // SAFETY: mutation check: dropped the outboxUnhealthy line from createLiveness.failing -> this test failed
  it('fails while the outbox is unhealthy and recovers with it', () => {
    let bad = true;
    const live = createLiveness({ now: () => 0, pools, reachable: async () => true, outboxUnhealthy: () => bad });
    expect(live.failing()).toEqual(['outbox']);
    bad = false;
    expect(live.failing()).toEqual([]);
  });
});
