import { dbFields, log } from '@credalent/observability';

const MAX_WAIT_MS = 30_000;

/**
 * One relay pass, and how long to wait before the next. A failing relay logged its full error once a second, which
 * can carry an outbox payload and adds to a log workspace that already reaches its daily cap (AIV-P1-261): a failure
 * streak is now one line when it starts, one more each time its cause changes, and one when it ends, and its passes
 * back off from one second, doubling, to 30. The first pass that works returns to one a second, inside AIV-P0-014's
 * 5-second send target.
 * shortcut: a pass stops at the first outbox that fails, so one broken outbox slows the others to the same back-off;
 * relay each outbox on its own once a second outbox failure is seen in practice.
 */
export function createRelayLoop(relayOnce: () => Promise<unknown>, now: () => number) {
  let failures = 0;
  let since = 0;
  let cause = '';
  return async (): Promise<number> => {
    try {
      await relayOnce();
      if (failures > 0) {
        log.info({ 'outbox.failures': failures, 'outbox.failing_ms': now() - since }, 'outbox relay recovered');
      }
      failures = 0;
      cause = '';
      return 1000;
    } catch (error) {
      failures++;
      if (failures === 1) since = now();
      // The error's name and the database's SQLSTATE only: its message could carry an outbox payload (AGENTS.md 1.2).
      const fields = { 'error.type': error instanceof Error ? error.name : 'unknown', ...dbFields(error) };
      const next = JSON.stringify(fields);
      // Once per cause: a refused connection that turns into a missing grant must not stay silent behind the first line.
      if (next !== cause) log.error({ ...fields, 'outbox.failures': failures }, 'outbox relay pass failed');
      cause = next;
      return Math.min(1000 * 2 ** (failures - 1), MAX_WAIT_MS);
    }
  };
}
