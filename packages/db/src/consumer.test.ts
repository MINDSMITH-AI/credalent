import { PostgresError } from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PoolTimeoutError, type Db } from './client.ts';
import {
  createConsumer,
  decide,
  limiter,
  MAX_DELIVERIES,
  MODEL_RETRY_MS,
  MODEL_RETRY_WINDOW_MS,
  type Delivery,
} from './consumer.ts';
import { newEnvelope } from './outbox.ts';

// AIV-P0-015: the retry and dead-letter decision table.
describe('decide', () => {
  it.each([
    ['handled', 1, { action: 'complete' }],
    ['handled', MAX_DELIVERIES, { action: 'complete' }],
    [{ invalid: 'invalid payload' }, 1, { action: 'deadLetter', reason: 'invalid payload' }],
    [{ invalid: 'unknown event type' }, 3, { action: 'deadLetter', reason: 'unknown event type' }],
    ['failed', 1, { action: 'abandon', delayMs: 1000 }],
    ['failed', 2, { action: 'abandon', delayMs: 2000 }],
    ['failed', 3, { action: 'abandon', delayMs: 4000 }],
    ['failed', 9, { action: 'abandon', delayMs: 30_000 }],
    ['failed', MAX_DELIVERIES, { action: 'deadLetter', reason: 'max deliveries' }],
  ] as const)('%j on delivery %i -> %j', (outcome, deliveryCount, settlement) => {
    expect(decide(outcome, deliveryCount)).toEqual(settlement);
  });
});

// AIV-P1-552. The log's fields and their telemetry export are proven in packages/observability; this is the consumer's line.
describe("Scenario: The worker's failure log names the database cause without any row value", () => {
  // SAFETY: mutation check: logged `{ ...dbFields(error), 'db.detail': error.detail }` with 'db.detail' allowlisted -> this test failed
  it('logs the code, table and schema of a PostgresError, and no text of the chunk it failed on', async () => {
    const error = new PostgresError({
      message: 'permission denied for Sara Al Qahtani',
      code: '42501',
      table_name: 'chunk',
      schema_name: 'ai',
      detail: 'Failing row contains (Sara Al Qahtani, eval harness).',
      hint: 'Sara Al Qahtani',
      where: 'Sara Al Qahtani',
    } as unknown as string);
    const event = { type: 'EvidenceRecorded.v1', payload: z.strictObject({}) };
    const consumer = createConsumer({
      // The connection is refused, as on test: the transaction rejects before the handler runs.
      db: { transaction: async () => Promise.reject(error) } as unknown as Db,
      queue: 'evidence',
      handlers: [{ event, inbox: {} as never, consumer: 'evidence.search.index', handle: async () => {} }],
      now: () => new Date(0),
    });
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const abandon = vi.fn(async () => {});
    try {
      await consumer.handle({
        body: newEnvelope(event, {
          workspaceId: '0190d4a2-0000-7000-8000-000000000001',
          payload: {},
          occurredAt: new Date(0),
        }),
        deliveryCount: 1,
        complete: async () => {},
        abandon,
        deadLetter: async () => {},
      });
      const line = stdout.mock.calls.map(([chunk]) => String(chunk)).join('');
      expect(JSON.parse(line)).toMatchObject({
        msg: 'message handler failed',
        'db.code': '42501',
        'db.table': 'chunk',
        'db.schema': 'ai',
      });
      expect(line).not.toMatch(/Sara|harness/);
    } finally {
      stdout.mockRestore();
    }
    expect(abandon).toHaveBeenCalledOnce();
  });
});

describe('Scenario: A consumer that keeps failing is visible before a spec times out', () => {
  const event = { type: 'EvidenceRecorded.v1', payload: z.strictObject({}) };
  const names = ['evidence.mapping.recorded', 'evidence.search.index'];
  /** One delivery of an event with two handlers, as EvidenceRecorded.v1 has, whose every transaction rejects. */
  async function attempts(error: Error): Promise<number> {
    const transaction = vi.fn(async () => Promise.reject(error));
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    await createConsumer({
      db: { transaction } as unknown as Db,
      queue: 'evidence',
      handlers: names.map((consumer) => ({ event, inbox: {} as never, consumer, handle: async () => {} })),
      now: () => new Date(0),
    }).handle({
      body: newEnvelope(event, {
        workspaceId: '0190d4a2-0000-7000-8000-000000000001',
        payload: {},
        occurredAt: new Date(0),
      }),
      deliveryCount: 1,
      complete: async () => {},
      abandon: async () => {},
      deadLetter: async () => {},
    });
    stdout.mockRestore();
    return transaction.mock.calls.length;
  }

  // SAFETY: mutation check: removed the break after a PoolTimeoutError -> this test failed (2 waits)
  it('a delivery that got no connection waits once, not once for each handler of its event', async () => {
    expect(await attempts(new PoolTimeoutError(30_000))).toBe(1);
  });

  it('any other failure still runs the remaining handlers', async () => {
    expect(await attempts(new Error('timeout'))).toBe(2);
  });

  // So the dead-letter alert is enough: a starved queue dead-letters within the deployed stage spec's 10-minute wait.
  it('ten deliveries that each wait 30 s for a connection dead-letter in under 8 minutes', () => {
    const backOffs = Array.from({ length: MAX_DELIVERIES - 1 }, (_, i) => decide('failed', i + 1)).map((s) =>
      s.action === 'abandon' ? s.delayMs : Number.NaN,
    );
    const waited = backOffs.reduce((a, b) => a + b, 0);
    expect(waited).toBe(151_000);
    expect(waited + MAX_DELIVERIES * 30_000).toBeLessThan(8 * 60_000);
  });
});

const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('limiter', () => {
  it('runs at most its number at once, in order, and frees the place of work that threw', async () => {
    const slots = limiter(2);
    const started: number[] = [];
    const gates = Array.from({ length: 4 }, () => Promise.withResolvers<void>());
    const runs = gates.map((gate, i) =>
      slots(async () => {
        started.push(i);
        await gate.promise;
      }),
    );
    await settled();
    expect(started).toEqual([0, 1]);
    gates[1]?.reject(new Error('model down'));
    await expect(runs[1]).rejects.toThrow('model down');
    await settled();
    expect(started).toEqual([0, 1, 2]);
    for (const gate of gates) gate.resolve();
    await Promise.allSettled(runs);
    expect(started).toEqual([0, 1, 2, 3]);
    expect(await slots(async () => 'free')).toBe('free');
  });

  // SAFETY: mutation check: dropped the abort listener -> this test failed (the waiting work ran)
  it('once the worker stops, refuses the work still waiting and any that would wait, and lets the rest finish', async () => {
    const stop = new AbortController();
    const slots = limiter(1, stop.signal);
    const gate = Promise.withResolvers<string>();
    const running = slots(() => gate.promise);
    const ran = vi.fn(async () => {});
    const waiting = slots(ran);
    stop.abort();
    await expect(waiting).rejects.toThrow('aborted');
    await expect(slots(ran)).rejects.toThrow('aborted');
    expect(ran).not.toHaveBeenCalled();
    gate.resolve('finished');
    expect(await running).toBe('finished');
  });

  // SAFETY: mutation check: removed the throw from createConsumer -> this test failed
  it('a consumer with a handler that holds a connection while it calls outside must be given slots', () => {
    const marked = {
      event: { type: 'LinkReadRequested.v1', payload: z.strictObject({}) },
      inbox: {} as never,
      consumer: 'evidence.link.read',
      holdsWhileCalling: true as const,
      handle: async () => {},
    };
    const opts = { db: {} as Db, queue: 'evidence', handlers: [marked], now: () => new Date(0) };
    expect(() => createConsumer(opts)).toThrow('evidence.link.read holds a connection while it calls outside');
    expect(() => createConsumer({ ...opts, slots: limiter(1) })).not.toThrow();
  });
});

const outage = (transient = true) =>
  Object.assign(new Error('AI task x unavailable'), { name: 'AiUnavailable', transient });

// AIV-P1-424: a model outage delays a message, it never loses it, and nothing waits in a slot.
describe('Scenario: A failing message never sleeps in its slot, and an outage uses no delivery', () => {
  const event = { type: 'EvidenceRecorded.v1', payload: z.strictObject({}) };
  const NOW = new Date('2026-12-27T09:00:00.000Z');
  const later = (ms: number) => new Date(NOW.getTime() + ms);

  async function deliver(error: Error, deliveryCount = 1, retry?: Delivery['retry'], scheduleFails = false) {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const schedule = vi.fn(async () => {
      if (scheduleFails) throw new Error('bus down');
      return '1';
    });
    const outcomes: string[] = [];
    const started = Date.now();
    await createConsumer({
      db: { transaction: async () => Promise.reject(error) } as unknown as Db,
      queue: 'evidence',
      handlers: [{ event, inbox: {} as never, consumer: 'evidence.mapping', handle: async () => {} }],
      now: () => NOW,
      scheduler: { schedule, cancel: async () => {} },
    }).handle({
      body: newEnvelope(event, {
        workspaceId: '0190d4a2-0000-7000-8000-000000000001',
        payload: {},
        occurredAt: NOW,
      }),
      deliveryCount,
      retry,
      complete: async () => void outcomes.push('complete'),
      abandon: async () => void outcomes.push('abandon'),
      deadLetter: async (reason) => void outcomes.push(`deadLetter: ${reason}`),
    });
    stdout.mockRestore();
    expect(Date.now() - started).toBeLessThan(1000);
    return { settled: outcomes, schedule };
  }

  // SAFETY: mutation check: removed the outage branch from `settle` -> this test failed (a back-off, a delivery used)
  it('schedules an outage 15 minutes later, with no delivery used', async () => {
    const { settled: how, schedule } = await deliver(outage(), 1);
    expect(how).toEqual(['complete']);
    expect(schedule).toHaveBeenCalledWith('evidence', expect.anything(), later(MODEL_RETRY_MS), {
      attempt: 0,
      outageSince: NOW.toISOString(),
    });
  });

  it('keeps the first outage time, and after 6 hours counts deliveries again', async () => {
    const since = later(-MODEL_RETRY_WINDOW_MS).toISOString();
    const { schedule } = await deliver(outage(), 1, { attempt: 2, outageSince: since });
    expect(schedule).toHaveBeenCalledWith('evidence', expect.anything(), later(4000), {
      attempt: 3,
      outageSince: since,
    });
  });

  it('reschedules another failure after its back-off, counting the delivery', async () => {
    const { settled: how, schedule } = await deliver(new Error('deadlock'), 1, { attempt: 4 });
    expect(how).toEqual(['complete']);
    expect(schedule).toHaveBeenCalledWith('evidence', expect.anything(), later(16_000), {
      attempt: 5,
      outageSince: undefined,
    });
  });

  it('does not treat a refusal no retry can change as an outage', async () => {
    const { schedule } = await deliver(outage(false), 1);
    expect(schedule).toHaveBeenCalledWith('evidence', expect.anything(), later(1000), expect.anything());
  });

  it('dead-letters once the deliveries of every copy reach the limit', async () => {
    expect((await deliver(new Error('x'), 1, { attempt: MAX_DELIVERIES - 1 })).settled).toEqual([
      'deadLetter: max deliveries',
    ]);
  });

  it('abandons at once when the copy cannot be scheduled', async () => {
    expect((await deliver(outage(), 1, undefined, true)).settled).toEqual(['abandon']);
  });
});
