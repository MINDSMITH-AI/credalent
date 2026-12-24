import { dbFields, log } from '@credalent/observability';

const MAX_WAIT_MS = 30_000;

/**
 * One relay pass, and how long to wait before the next. A refused relay (the old revision still holds the login's
 * connections during a deploy) used to log its full error once a second and fill the log workspace's daily cap
 * (AIV-P1-261): a failure streak is now one line when it starts and one when it ends, and its passes back off from one
 * second, doubling, to 30. The first pass that works returns to one a second, inside AIV-P0-014's 5-second send target.
 */
export function createRelayLoop(relayOnce: () => Promise<unknown>, now: () => number) {
  let failures = 0;
  let since = 0;
  return async (): Promise<number> => {
    try {
      await relayOnce();
      if (failures > 0) {
        log.info({ 'outbox.failures': failures, 'outbox.failing_ms': now() - since }, 'outbox relay recovered');
      }
      failures = 0;
      return 1000;
    } catch (error) {
      failures++;
      if (failures === 1) {
        since = now();
        // The error's name and the database's SQLSTATE only: its message could carry an outbox payload (AGENTS.md 1.2).
        log.error(
          { 'error.type': error instanceof Error ? error.name : 'unknown', ...dbFields(error), 'outbox.failures': 1 },
          'outbox relay pass failed',
        );
      }
      return Math.min(1000 * 2 ** (failures - 1), MAX_WAIT_MS);
    }
  };
}
