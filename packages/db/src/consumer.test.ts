import { PostgresError } from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Db } from './client.ts';
import { createConsumer, decide, MAX_DELIVERIES } from './consumer.ts';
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
      signal: AbortSignal.abort(),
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

// AIV-P1-552: a queue whose deliveries all fail on the database dead-letters within the deployed stage spec's 10-minute
// wait, so the dead-letter alert is enough and no failure-rate alert is needed.
it('ten deliveries that each wait 30 s for a connection dead-letter in under 8 minutes', () => {
  const backOffs = Array.from({ length: MAX_DELIVERIES - 1 }, (_, i) => decide('failed', i + 1)).map((s) =>
    s.action === 'abandon' ? s.delayMs : Number.NaN,
  );
  const waited = backOffs.reduce((a, b) => a + b, 0);
  expect(waited).toBe(151_000);
  expect(waited + MAX_DELIVERIES * 30_000).toBeLessThan(8 * 60_000);
});
