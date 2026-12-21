import { isReachable, type Db } from '@credalent/db';

/** A stalled event loop or a wedged pool fails liveness, so the container restarts (AIV-P1-422). */
export const MAX_LOOP_LAG_MS = 30_000;
export const MAX_POOL_STALL_MS = 5 * 60_000;

/**
 * `beat` runs on a timer, so a loop that was blocked shows as a stale beat as soon as the probe is served again.
 * Each probe queues a `select 1` on each of the consumers' pools behind the deliveries waiting there, and it counts
 * whenever it gets its turn: the pools are smaller than the messages in flight, so a full one is ordinary back-pressure,
 * and only one that answered nothing for `MAX_POOL_STALL_MS` is stuck (AIV-P1-552).
 */
export function createLiveness(opts: {
  now(): number;
  pools: readonly Db[];
  /** Replaceable in a test. */
  reachable?: (db: Db, ms: number) => Promise<boolean>;
  /** True after repeated failed outbox sends: the Service Bus link did not heal (AIV-P1-706). */
  outboxUnhealthy?: () => boolean;
}) {
  const reachable = opts.reachable ?? isReachable;
  let lastBeat = opts.now();
  let answeredAt = opts.now();
  return {
    beat: () => void (lastBeat = opts.now()),
    /** The names of what is failing; empty when alive. */
    failing(): string[] {
      const failing: string[] = [];
      if (opts.now() - lastBeat > MAX_LOOP_LAG_MS) failing.push('event-loop');
      void Promise.all(opts.pools.map((pool) => reachable(pool, MAX_POOL_STALL_MS))).then(
        (answers) => answers.every(Boolean) && (answeredAt = opts.now()),
      );
      if (opts.outboxUnhealthy?.()) failing.push('outbox');
      if (opts.now() - answeredAt > MAX_POOL_STALL_MS) failing.push('consumer-pool');
      return failing;
    },
  };
}
