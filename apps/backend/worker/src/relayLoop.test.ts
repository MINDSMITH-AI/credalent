import { log } from '@credalent/observability';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRelayLoop } from './relayLoop.ts';

// AIV-P1-261: a scripted relay and a clock the test moves; no data involved. The secret stands for an outbox payload.
const secret = 'sara@example.com {"payload":"Sara Al Qahtani"}';
const refused = Object.assign(new Error(secret), { name: 'PostgresError', code: '53300' });

afterEach(() => vi.restoreAllMocks());

function loop(outcomes: (Error | undefined)[]) {
  let at = 0;
  const pass = createRelayLoop(
    async () => {
      const outcome = outcomes.shift();
      if (outcome) throw outcome;
    },
    () => at,
  );
  /** Runs every scripted pass, moving the clock by each wait as the worker's sleep does. */
  const run = async () => {
    const waits: number[] = [];
    while (outcomes.length) {
      const wait = await pass();
      waits.push(wait);
      at += wait;
    }
    return waits;
  };
  return run;
}

describe('Scenario: A failing relay logs once per failure streak, not once a second', () => {
  it('logs the failure once, backs off 1, 2, 4 … 30 s, logs the recovery once and returns to one pass a second', async () => {
    const error = vi.spyOn(log, 'error').mockImplementation(() => {});
    const info = vi.spyOn(log, 'info').mockImplementation(() => {});

    const waits = await loop([...Array<Error>(8).fill(refused), undefined, undefined])();

    expect(waits).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000, 30_000, 1000, 1000]);
    expect(error.mock.calls).toEqual([
      [{ 'error.type': 'PostgresError', 'db.code': '53300', 'outbox.failures': 1 }, 'outbox relay pass failed'],
    ]);
    // The streak ran from its first failure to the pass that worked: every wait in between.
    expect(info.mock.calls).toEqual([
      [{ 'outbox.failures': 8, 'outbox.failing_ms': 121_000 }, 'outbox relay recovered'],
    ]);
  });

  it('a second streak is logged again, and starts from one second', async () => {
    const error = vi.spyOn(log, 'error').mockImplementation(() => {});
    vi.spyOn(log, 'info').mockImplementation(() => {});

    expect(await loop([refused, undefined, refused, refused])()).toEqual([1000, 1000, 1000, 2000]);
    expect(error).toHaveBeenCalledTimes(2);
  });

  it('a streak whose cause changes logs the new cause once, and keeps backing off', async () => {
    const error = vi.spyOn(log, 'error').mockImplementation(() => {});
    vi.spyOn(log, 'info').mockImplementation(() => {});
    const denied = Object.assign(new Error(secret), { name: 'PostgresError', code: '42501' });

    expect(await loop([refused, refused, denied, denied])()).toEqual([1000, 2000, 4000, 8000]);
    expect(error.mock.calls).toEqual([
      [{ 'error.type': 'PostgresError', 'db.code': '53300', 'outbox.failures': 1 }, 'outbox relay pass failed'],
      [{ 'error.type': 'PostgresError', 'db.code': '42501', 'outbox.failures': 3 }, 'outbox relay pass failed'],
    ]);
  });

  it('a relay that never fails logs nothing', async () => {
    const error = vi.spyOn(log, 'error').mockImplementation(() => {});
    const info = vi.spyOn(log, 'info').mockImplementation(() => {});

    expect(await loop([undefined, undefined])()).toEqual([1000, 1000]);
    expect(error).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
  });
});

describe('Scenario: No candidate data reaches the log through the relay error', () => {
  // SAFETY: mutation check: logged `{ err: error }` again in createRelayLoop -> this test failed
  it('the line carries the error type, the SQLSTATE and counts, never the message', async () => {
    const error = vi.spyOn(log, 'error').mockImplementation(() => {});
    const info = vi.spyOn(log, 'info').mockImplementation(() => {});

    await loop([refused, new Error(secret), undefined])();
    expect(error).toHaveBeenCalledTimes(2);

    // pino would serialise a logged Error with its message; JSON alone drops it.
    const logged = JSON.stringify([...error.mock.calls, ...info.mock.calls], (_, value: unknown) =>
      value instanceof Error ? value.message : value,
    );
    expect(logged).not.toMatch(/sara|example\.com|payload|Qahtani/i);
  });
});
