import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { context, metrics, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { MeterProvider, MetricReader, type ResourceMetrics } from '@opentelemetry/sdk-metrics';
import { TracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import {
  createDb,
  inboxTable,
  newEnvelope,
  POOLS,
  uuidv7,
  type Db,
  type Envelope,
  type EventDefinition,
} from '@credalent/db';
import type { Delivery, Handler } from '@credalent/db/consumer';
import { sql } from 'drizzle-orm';
import { pgSchema } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

// AIV-P0-015 acceptance scenarios for the consumer wrapper against real PostgreSQL as aivera_app (row-level security
// applies). Service Bus is a fake delivery that records how each message was settled.
// shortcut: no Service Bus emulator (it needs a SQL Server container); settlement and scheduling are faked at the SDK
// boundary here and in apps/backend/worker/src/serviceBus.test.ts. Add the emulator when a consumer depends on broker behaviour.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const W1 = '0190d4a2-0000-7000-8000-000000000001';
const W2 = '0190d4a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-11-10T10:00:00.000Z');

// A test module schema with an inbox, as a consuming module's migrations create it (inboxTable's doc comment).
// The first real inbox (notifications, AIV-P0-017) is migration-backed and covered by the tenancy catalogue suite.
const inbox = inboxTable(pgSchema('worker_test'));
const AssessmentRequested: EventDefinition<{ applicationId: string }> = {
  type: 'AssessmentRequested.v1',
  payload: z.strictObject({ applicationId: z.uuid() }),
};

class TestReader extends MetricReader {
  protected override onForceFlush = async () => {};
  protected override onShutdown = async () => {};
}
const reader = new TestReader();
const spans = new InMemorySpanExporter();

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let createConsumer: typeof import('@credalent/db/consumer').createConsumer;
let limiter: typeof import('@credalent/db/consumer').limiter;
let runs: string[];
let failuresLeft: number;
const lineTraces = new Map<string, string | undefined>();

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const handler: Handler<{ applicationId: string }> = {
  event: AssessmentRequested,
  inbox,
  consumer: 'assessment.run',
  async handle(_tx, payload) {
    if (failuresLeft > 0) {
      failuresLeft--;
      throw new Error('timeout');
    }
    runs.push(payload.applicationId);
    // What `log` would stamp on a line written here: the active span's trace id (packages/observability).
    lineTraces.set(payload.applicationId, trace.getActiveSpan()?.spanContext().traceId);
  },
};

const consumer = () => createConsumer({ db: app, queue: 'assessment', handlers: [handler], now: () => NOW });

/** A fake Service Bus delivery that records its settlement. */
function delivery(body: unknown, deliveryCount = 1) {
  const settled: string[] = [];
  const d: Delivery = {
    body,
    deliveryCount,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  };
  return { d, settled };
}

const message = (workspaceId = W1): Envelope =>
  newEnvelope(AssessmentRequested, { workspaceId, payload: { applicationId: uuidv7() }, occurredAt: NOW });

const deadLetterCount = async (queue: string) => {
  const { resourceMetrics } = (await reader.collect()) as { resourceMetrics: ResourceMetrics };
  const metric = resourceMetrics.scopeMetrics
    .flatMap((s) => s.metrics)
    .find((m) => m.descriptor.name === 'credalent.worker.dead_lettered');
  return (
    metric?.dataPoints.filter((p) => p.attributes['queue'] === queue).reduce((n, p) => n + Number(p.value), 0) ?? 0
  );
};

beforeAll(async () => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: spans })] }));
  // The counter is created when the module loads, so the meter provider comes first (as initTelemetry in the worker).
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  ({ createConsumer, limiter } = await import('@credalent/db/consumer'));

  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  await admin.$client.unsafe(`
    create schema worker_test;
    grant usage on schema worker_test to aivera_app;
    create table worker_test.inbox (consumer text not null, message_id uuid not null, workspace_id uuid not null,
      handled_at timestamptz not null, primary key (consumer, message_id));
    alter table worker_test.inbox enable row level security;
    alter table worker_test.inbox force row level security;
    create policy inbox_tenant_isolation on worker_test.inbox
      using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
      with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
    grant select, insert on worker_test.inbox to aivera_app;
    create table worker_test.result (workspace_id uuid not null, application_id uuid not null);
    alter table worker_test.result enable row level security;
    alter table worker_test.result force row level security;
    create policy result_tenant_isolation on worker_test.result
      using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
      with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
    grant select, insert on worker_test.result to aivera_app;
  `);
  app = createDb(urlFor('aivera_app'), { max: 2 });
});

beforeEach(() => {
  runs = [];
  failuresLeft = 0;
  spans.reset();
});

afterAll(async () => {
  await Promise.all([app, admin].map((db) => db?.$client.end()));
  await container?.stop();
  trace.disable();
  propagation.disable();
  context.disable();
  metrics.disable();
});

describe('Scenario: A message is handled once even if delivered twice', () => {
  // SAFETY: mutation check: inbox insert without onConflictDoNothing -> this test failed (second delivery abandoned)
  it('runs the assessment once and completes the second delivery without work', async () => {
    const m = message();
    const first = delivery(m);
    const second = delivery(m);
    await consumer().handle(first.d);
    await consumer().handle(second.d);

    expect(runs).toEqual([(m.payload as { applicationId: string }).applicationId]);
    expect(first.settled).toEqual(['complete']);
    expect(second.settled).toEqual(['complete']);
    const rows = await admin.execute(
      sql`select consumer, workspace_id from worker_test.inbox where message_id = ${m.id}`,
    );
    expect([...rows]).toEqual([{ consumer: 'assessment.run', workspace_id: W1 }]);
  });

  // SAFETY: mutation check: policy on worker_test.inbox changed to using (true) -> this test failed (W1 saw the W2 row)
  it('writes the inbox row in the envelope workspace only (row-level security)', async () => {
    const m = message(W2);
    await consumer().handle(delivery(m).d);
    const seen = await app.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.workspace_id', ${W1}, true)`);
      return tx.execute(sql`select 1 from worker_test.inbox where message_id = ${m.id}`);
    });
    expect(seen).toHaveLength(0);
  });
});

// AIV-P0-010 "Worker jobs carry their workspace", moved here with the consumer wrapper.
describe('Scenario: Worker jobs carry their workspace', () => {
  it('runs the handler with app.workspace_id set to the envelope workspace', async () => {
    const settings: string[] = [];
    const scoped: Handler<unknown> = {
      ...handler,
      consumer: 'workspace.probe',
      async handle(tx) {
        const [row] = await tx.execute<{ id: string }>(sql`select current_setting('app.workspace_id') as id`);
        settings.push(row?.id ?? '');
      },
    };
    const c = createConsumer({ db: app, queue: 'assessment', handlers: [scoped], now: () => NOW });
    await c.handle(delivery(message(W2)).d);
    expect(settings).toEqual([W2]);
  });
});

describe('Scenario: Transient failures are retried', () => {
  // SAFETY: mutation check: inbox row inserted in its own transaction before the handler -> this test failed (attempt 2 skipped as a duplicate)
  it('abandons the first two attempts at once and succeeds on the third', async () => {
    failuresLeft = 2;
    const m = message();
    const settled: string[] = [];
    const started = Date.now();
    for (const count of [1, 2, 3]) {
      const attempt = delivery(m, count);
      await consumer().handle(attempt.d);
      settled.push(...attempt.settled);
    }
    expect(settled).toEqual(['abandon', 'abandon', 'complete']);
    expect(runs).toHaveLength(1);
    expect(Date.now() - started).toBeLessThan(2000); // nothing waits in the slot (AIV-P1-424)
  });

  it('dead-letters after the tenth delivery fails', async () => {
    failuresLeft = 1;
    const last = delivery(message(), 10);
    await consumer().handle(last.d);
    expect(last.settled).toEqual(['deadLetter: max deliveries']);
  });
});

describe('Scenario: Poison messages are dead-lettered', () => {
  // SAFETY: mutation check: payload not parsed with the event schema -> this test failed (handler ran on a bad payload)
  it('dead-letters an invalid payload on the first delivery and counts it for the queue', async () => {
    const before = await deadLetterCount('assessment');
    const poison = delivery({ ...message(), payload: { applicationId: 'not-a-uuid' } });
    await consumer().handle(poison.d);

    expect(poison.settled).toEqual(['deadLetter: invalid payload']);
    expect(runs).toEqual([]);
    expect(await deadLetterCount('assessment')).toBe(before + 1);
  });

  // SAFETY: mutation check: envelopeSchema.workspaceId made z.string().optional() -> this test failed (handler ran / withWorkspace threw)
  it('dead-letters an envelope without a valid workspace id, and an unknown event type', async () => {
    const { workspaceId: _omitted, ...withoutWorkspace } = message();
    const missing = delivery(withoutWorkspace);
    const noWorkspace = delivery({ ...message(), workspaceId: 'not-a-uuid' });
    const unknown = delivery({ ...message(), type: 'Unknown.v1' });
    await consumer().handle(missing.d);
    await consumer().handle(noWorkspace.d);
    await consumer().handle(unknown.d);
    expect(runs).toEqual([]);
    expect(missing.settled).toEqual(['deadLetter: invalid payload']);
    expect(noWorkspace.settled).toEqual(['deadLetter: invalid payload']);
    expect(unknown.settled).toEqual(['deadLetter: unknown event type']);
  });
});

describe('Scenario: Shutdown does not lose work', () => {
  it('lets the message in flight complete before drain resolves', async () => {
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    const c = createConsumer({
      db: app,
      queue: 'assessment',
      handlers: [{ ...handler, handle: () => gate } as Handler<unknown>],
      now: () => NOW,
    });
    const inFlight = delivery(message());
    void c.handle(inFlight.d);
    let drained = false;
    const draining = c.drain().then(() => (drained = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect(drained).toBe(false);
    release();
    await draining;
    expect(inFlight.settled).toEqual(['complete']);
  });

  // SAFETY: mutation check: the old sleep before abandon restored -> this test failed (over a second)
  it('abandons a failed message for redelivery at once instead of waiting out its back-off', async () => {
    failuresLeft = 1;
    const c = consumer();
    const failing = delivery(message(), 8);
    const started = Date.now();
    void c.handle(failing.d);
    await c.drain();
    expect(failing.settled).toEqual(['abandon']);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

// AIV-P1-424 "Outage ends": the messages wait out a model outage as scheduled copies, none dead-lettered.
describe('Scenario: A model outage delays work, it never loses it', () => {
  // SAFETY: mutation check: removed the outage branch from `settle` -> this test failed (abandoned or re-run early)
  it('handles all 20 messages after a 5 minute outage', async () => {
    let at = NOW.getTime();
    const back = NOW.getTime() + 5 * 60_000;
    const done: string[] = [];
    const queued: { body: Envelope; due: number; retry: Delivery['retry'] }[] = [];
    const settled: string[] = [];
    const c = createConsumer({
      db: app,
      queue: 'assessment',
      now: () => new Date(at),
      handlers: [
        {
          ...handler,
          handle: async (_tx: unknown, payload: { applicationId: string }) => {
            if (at < back) throw Object.assign(new Error('unavailable'), { name: 'AiUnavailable', transient: true });
            done.push(payload.applicationId);
          },
        } as Handler<unknown>,
      ],
      scheduler: {
        schedule: async (_queue, body, due, retry) => (queued.push({ body, due: due.getTime(), retry }), '1'),
        cancel: async () => {},
      },
    });
    const send = (body: unknown, retry?: Delivery['retry']) => {
      const { d, settled: s } = delivery(body);
      return c.handle({ ...d, retry }).then(() => settled.push(...s));
    };
    await Promise.all(Array.from({ length: 20 }, () => send(message())));
    expect(done).toEqual([]);
    expect(queued).toHaveLength(20);
    at = Math.max(...queued.map((m) => m.due));
    await Promise.all(queued.map((m) => send(m.body, m.retry)));
    expect(done).toHaveLength(20);
    expect(settled.every((s) => s === 'complete')).toBe(true);
  });
});

// AIV-P1-165 "Each worker message has its own trace id": before, every message continued its server action's trace, and
// each handler's own events carried it on, so one upload of 30 CVs put every worker log line under one trace id.
describe('Scenario: Each worker message has its own trace id', () => {
  // SAFETY: mutation check: started the handler span with the envelope's correlation id as parent again -> this test
  // failed (both messages' lines carried the action's trace id)
  it('handles two messages of one server action in two traces, each linked to the action that wrote them', async () => {
    const { first, second, action } = trace.getTracer('test').startActiveSpan('action addApplicants', (span) => {
      const result = { first: message(), second: message(), action: span.spanContext() };
      span.end();
      return result;
    });
    expect(first.correlationId).toBe(second.correlationId);
    // At once, as the receiver delivers them (four at a time): neither handler runs in the other's trace.
    await Promise.all([consumer().handle(delivery(first).d), consumer().handle(delivery(second).d)]);

    const handled = spans.getFinishedSpans().filter((s) => s.name === 'worker.handle AssessmentRequested.v1');
    const traceOf = (m: Envelope) =>
      handled.find((s) => s.attributes['outbox.event_id'] === m.id)?.spanContext().traceId;
    expect(handled).toHaveLength(2);
    expect(traceOf(first)).toMatch(/^[0-9a-f]{32}$/);
    expect(traceOf(second)).toMatch(/^[0-9a-f]{32}$/);
    expect(traceOf(first)).not.toBe(traceOf(second));
    expect([traceOf(first), traceOf(second)]).not.toContain(action.traceId);
    // The trace id the logger stamps on a line (the active span's) is the message's own, inside its handler.
    expect(lineTraces.get((first.payload as { applicationId: string }).applicationId)).toBe(traceOf(first));
    expect(lineTraces.get((second.payload as { applicationId: string }).applicationId)).toBe(traceOf(second));
    // The action stays one step away: a link, not a parent.
    for (const span of handled) {
      expect(span.parentSpanContext).toBeUndefined();
      expect(span.links.map((l) => [l.context.traceId, l.context.spanId])).toEqual([[action.traceId, action.spanId]]);
    }
  });

  // AIV-P1-125 "Queue lag is watched": the span names its queue and the lag from enqueue to handler start.
  it('names the queue and the lag from enqueue to handler start', async () => {
    const { d } = delivery(message());
    await consumer().handle({ ...d, enqueuedAt: new Date(NOW.getTime() - 90_000) });
    const [handled] = spans.getFinishedSpans().filter((s) => s.name === 'worker.handle AssessmentRequested.v1');
    expect(handled?.attributes).toMatchObject({
      'credalent.worker.queue': 'assessment',
      'credalent.worker.lag_ms': 90_000,
    });
  });

  it('a message with no correlation id still gets a trace of its own, with no link', async () => {
    await consumer().handle(delivery({ ...message(), correlationId: null }).d);
    const [handled] = spans.getFinishedSpans().filter((s) => s.name === 'worker.handle AssessmentRequested.v1');
    expect(handled?.spanContext().traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(handled?.links).toEqual([]);
  });
});

// AIV-P1-422: a handler that calls outside runs read first, call outside, write last, and the inbox row is claimed by
// its write, so two copies in flight store one result.
const steppedHandler = (call: () => Promise<void>): Handler<{ applicationId: string }> => ({
  event: AssessmentRequested,
  inbox,
  consumer: 'assessment.stepped',
  async run(steps, payload) {
    await steps.read((tx) => tx.execute(sql`select 1`));
    await call();
    await steps.write((tx) =>
      tx.execute(
        sql`insert into worker_test.result (workspace_id, application_id) values (${W1}, ${payload.applicationId})`,
      ),
    );
  },
});
const consumerOf = (h: Handler<{ applicationId: string }>) =>
  createConsumer({ db: app, queue: 'assessment', handlers: [h], now: () => NOW });
const applicationOf = (m: Envelope) => (m.payload as { applicationId: string }).applicationId;
const results = async (applicationId: string) => [
  ...(await admin.execute(sql`select 1 from worker_test.result where application_id = ${applicationId}`)),
];

describe('Scenario: Handlers read, call outside, then write', () => {
  // SAFETY: mutation check: the first write no longer claimed the inbox row -> this test failed (two results stored)
  it('two copies of one message in flight at once store one result, and both complete', async () => {
    const m = message();
    let arrived = 0;
    const { promise: both, resolve } = Promise.withResolvers<void>();
    const h = steppedHandler(async () => {
      if (++arrived === 2) resolve();
      await both;
    });
    const first = delivery(m);
    const second = delivery(m);
    await Promise.all([consumerOf(h).handle(first.d), consumerOf(h).handle(second.d)]);
    expect(arrived).toBe(2);
    expect(await results(applicationOf(m))).toHaveLength(1);
    expect([first.settled, second.settled]).toEqual([['complete'], ['complete']]);
  });

  // SAFETY: mutation check: ran the steps inside one transaction -> this test failed (idle in transaction during the call)
  it('holds no transaction open while the outside call runs', async () => {
    let oldest = 0;
    const sampler = setInterval(() => {
      void admin
        .execute<{ age: number }>(
          sql`select coalesce(max(extract(epoch from clock_timestamp() - state_change)), 0)::float as age
              from pg_stat_activity where state = 'idle in transaction' and usename = 'aivera_app'`,
        )
        .then(([row]) => void (oldest = Math.max(oldest, row?.age ?? 0)));
    }, 100);
    try {
      await consumerOf(steppedHandler(() => new Promise((resolve) => setTimeout(resolve, 1500)))).handle(
        delivery(message()).d,
      );
    } finally {
      clearInterval(sampler);
    }
    expect(oldest).toBeLessThan(0.5);
  });

  it('a delivery after a handled one makes no outside call', async () => {
    const m = message();
    let calls = 0;
    const h = steppedHandler(async () => void calls++);
    await consumerOf(h).handle(delivery(m).d);
    const again = delivery(m, 2);
    await consumerOf(h).handle(again.d);
    expect(calls).toBe(1);
    expect(again.settled).toEqual(['complete']);
  });

  it('a handler that stores nothing is still claimed, and one that throws before its write is not', async () => {
    const quiet: Handler<{ applicationId: string }> = {
      event: AssessmentRequested,
      inbox,
      consumer: 'assessment.quiet',
      run: async () => undefined,
    };
    const m = message();
    await consumerOf(quiet).handle(delivery(m).d);
    const claimed = await admin.execute(
      sql`select 1 from worker_test.inbox where message_id = ${m.id} and consumer = 'assessment.quiet'`,
    );
    expect(claimed).toHaveLength(1);

    const flaky = message();
    let fail = true;
    const h = steppedHandler(async () => {
      if (fail) throw new Error('timeout');
    });
    const first = delivery(flaky);
    await consumerOf(h).handle(first.d);
    expect(first.settled).toEqual(['abandon']);
    fail = false;
    const second = delivery(flaky, 2);
    await consumerOf(h).handle(second.d);
    expect(second.settled).toEqual(['complete']);
    expect(await results(applicationOf(flaky))).toHaveLength(1);
  });

  // SAFETY: mutation check: opened the step's transaction without the workspace setting -> this test failed (the W1 row was visible)
  it("a step sees and writes only its envelope's workspace (row-level security)", async () => {
    const m = message(W2);
    const applicationId = applicationOf(m);
    await admin.execute(
      sql`insert into worker_test.result (workspace_id, application_id) values (${W1}, ${applicationId})`,
    );
    let seen = -1;
    let refused = false;
    const h: Handler<{ applicationId: string }> = {
      event: AssessmentRequested,
      inbox,
      consumer: 'assessment.isolated',
      async run(steps) {
        seen = (
          await steps.read((tx) =>
            tx.execute(sql`select 1 from worker_test.result where application_id = ${applicationId}`),
          )
        ).length;
        refused = await steps
          .read((tx) =>
            tx.execute(
              sql`insert into worker_test.result (workspace_id, application_id) values (${W1}, ${applicationId})`,
            ),
          )
          .then(
            () => false,
            () => true,
          );
      },
    };
    const d = delivery(m);
    await consumerOf(h).handle(d.d);
    expect(d.settled).toEqual(['complete']);
    expect([seen, refused]).toEqual([0, true]);
  });
});

// AIV-P1-552: the worker has fewer connections than messages in flight, and some handlers still call a model while they
// hold one. Pool and slots as apps/backend/worker/src/main.ts sizes them.
describe('Scenario: A slow model never keeps the last connection from other work', () => {
  // SAFETY: mutation check: ran the marked handlers without `slots` -> this test failed (all 4 connections held by outside calls)
  it('with every outside-calling handler of three queues waiting on its model, a delivery that calls nothing completes', async () => {
    const pool = createDb(urlFor('aivera_app'), { max: POOLS.worker.main, acquireTimeoutMs: 2_000 });
    const slots = limiter(POOLS.worker.main - 1);
    const { promise: answered, resolve: answer } = Promise.withResolvers<void>();
    let holding = 0;
    const slow: Handler<{ applicationId: string }> = {
      event: AssessmentRequested,
      inbox,
      consumer: 'assessment.slow',
      holdsWhileCalling: true,
      handle: async () => {
        holding++;
        await answered;
      },
    };
    const on = (queue: string, each: Handler<{ applicationId: string }>) =>
      createConsumer({ db: pool, queue, handlers: [each], now: () => NOW, slots });
    const deliveries = ['assessment', 'evidence', 'jobs'].flatMap((queue) =>
      Array.from({ length: 4 }, () => ({ consumer: on(queue, slow), ...delivery(message()) })),
    );
    const handled = deliveries.map(({ consumer: each, d }) => each.handle(d));
    try {
      await expect.poll(() => holding).toBe(POOLS.worker.main - 1);
      const quick = delivery(message());
      await on('notifications', handler).handle(quick.d);
      expect(quick.settled).toEqual(['complete']);
      expect(holding).toBe(POOLS.worker.main - 1);
    } finally {
      answer();
      await Promise.all(handled);
      await pool.$client.end();
    }
    expect(deliveries.map(({ settled }) => settled)).toEqual(deliveries.map(() => ['complete']));
  });
});
