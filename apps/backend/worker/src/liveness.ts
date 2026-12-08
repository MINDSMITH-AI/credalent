import { isReachable, type Db } from '@credalent/db';

/** A stalled event loop or an exhausted consumer pool fails liveness, so the container restarts (AIV-P1-422). */
export const MAX_LOOP_LAG_MS = 30_000;
const POOL_WAIT_MS = 10_000;

/**
 * `beat` runs on a timer, so a loop that was blocked shows as a stale beat as soon as the probe is served again.
 * `select 1` on the consumers' own pool queues behind every connection in use, so it times out when that pool is
 * exhausted. Readiness keeps a pool of its own (apps/backend/worker/src/main.ts).
 */
export function createLiveness(opts: {
  now(): number;
  pool: Db;
  /** Replaceable in a test. */
  reachable?: (db: Db, ms: number) => Promise<boolean>;
}) {
  const reachable = opts.reachable ?? isReachable;
  let lastBeat = opts.now();
  return {
    beat: () => void (lastBeat = opts.now()),
    /** The names of what is failing; empty when alive. */
    async failing(): Promise<string[]> {
      const failing: string[] = [];
      if (opts.now() - lastBeat > MAX_LOOP_LAG_MS) failing.push('event-loop');
      if (!(await reachable(opts.pool, POOL_WAIT_MS))) failing.push('consumer-pool');
      return failing;
    },
  };
}
