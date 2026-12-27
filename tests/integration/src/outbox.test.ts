import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { TracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { PersonCreatedV1, type CandidatesContract, type FindOrCreatePersonInput } from '@credalent/candidates';
import { createCandidates } from '@credalent/candidates/composition';
import { createDb, enqueue, outboxTable, uuidv7, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createRelay, MAX_SEND_ATTEMPTS, outboxReadings, type RelayPorts } from '@credalent/db/relay';
import { listParked, pruneMessages, requeueParked } from '@credalent/db/retention';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { pgSchema } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// AIV-P0-014 acceptance scenarios against real PostgreSQL: the app writes as aivera_app (row-level security applies),
// the relay reads as aivera_relay. Service Bus is a fake sender that records what it accepted. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const NOW = new Date('2026-11-18T09:00:00.000Z');
const outbox = outboxTable(pgSchema('candidates'));
const spans = new InMemorySpanExporter();

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let relayDbs: Db[];
let workspaces: WorkspacesContract;
let candidates: CandidatesContract;
let w1: string;
let w2: string;
let clock: Date;
let sent: { queue: string; envelope: Envelope }[];

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const as = <T>(workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId: ALEX }, workspaceId, fn);

let n = 0;
const person = (): FindOrCreatePersonInput => ({
  displayName: 'Sara Al Qahtani',
  identifiers: [{ type: 'email', value: `sara.alqahtani+${++n}@example.com` }],
  synthetic: true,
});

const relay = (overrides: Partial<RelayPorts> = {}) =>
  createRelay({
    db: relayDbs[0] as Db,
    schemas: ['candidates'],
    queueFor: (type) => (type === PersonCreatedV1.type ? 'candidates' : undefined),
    send: async (queue, envelope) => void sent.push({ queue, envelope }),
    now: () => clock,
    ...overrides,
  });

const rows = () =>
  admin.execute<{ id: string; workspace_id: string; attempts: number; sent_at: string | null }>(
    sql`select id, workspace_id, attempts, sent_at from candidates.outbox order by id`,
  );

/** Enqueues `count` PersonCreated.v1 events straight through the outbox helper, as a module would. */
const enqueueMany = (count: number) =>
  withWorkspace(app, w1, async (tx) => {
    for (let i = 0; i < count; i++) {
      const personId = uuidv7();
      await enqueue(tx, outbox, PersonCreatedV1, {
        workspaceId: w1,
        payload: { personId },
        dedupeKey: `person:${personId}`,
        occurredAt: NOW,
      });
    }
  });

beforeAll(async () => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: spans })] }));

  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  relayDbs = [createDb(urlFor('aivera_relay'), { max: 1 }), createDb(urlFor('aivera_relay'), { max: 1 })];
  workspaces = createWorkspaces(app, createAudit(app));
  candidates = createCandidates(workspaces, () => NOW);
  const newWorkspace = async (name: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: ALEX }))
      .id;
  w1 = await newWorkspace('Demo Hiring Co');
  w2 = await newWorkspace('Gulf Talent Partners');
});

beforeEach(async () => {
  // Every scenario starts with nothing waiting (admin is the container superuser, outside row-level security).
  await admin.execute(sql`update candidates.outbox set sent_at = now() where sent_at is null`);
  clock = new Date(NOW.getTime() + 1000);
  sent = [];
  spans.reset();
});

afterAll(async () => {
  await Promise.all([app, admin, ...(relayDbs ?? [])].map((db) => db?.$client.end()));
  await container?.stop();
  trace.disable();
  propagation.disable();
  context.disable();
});

describe('Scenario: An event is sent after its change commits', () => {
  it('creating a person writes PersonCreated.v1 to candidates.outbox, and one relay pass sends and marks it', async () => {
    const before = (await rows()).length;
    const { personId, actionSpan } = await trace
      .getTracer('test')
      .startActiveSpan('action createPerson', async (span) => {
        const result = await as(w1, (ctx) => candidates.findOrCreatePerson(ctx, person()));
        span.end();
        return { personId: result.personId, actionSpan: span.spanContext() };
      });

    const [row] = await admin.execute<{ id: string; type: string; payload: unknown; correlation_id: string }>(
      sql`select id, type, payload, correlation_id from candidates.outbox where sent_at is null`,
    );
    expect((await rows()).length).toBe(before + 1);
    expect(row).toMatchObject({ type: 'PersonCreated.v1', payload: { personId } });
    expect(row?.correlation_id).toBe(`00-${actionSpan.traceId}-${actionSpan.spanId}-01`);

    expect(await relay()()).toEqual({ sent: 1, failed: 0 });
    expect(sent).toEqual([
      {
        queue: 'candidates',
        envelope: {
          id: row?.id,
          type: 'PersonCreated.v1',
          workspaceId: w1,
          occurredAt: NOW.toISOString(),
          payload: { personId },
          correlationId: row?.correlation_id,
        },
      },
    ]);
    expect((await rows()).find((r) => r.id === row?.id)?.sent_at).not.toBeNull();

    // One trace from the server action through the relay (the worker handler hop: worker.test.ts).
    const relaySpan = spans.getFinishedSpans().find((s) => s.name === 'outbox.relay PersonCreated.v1');
    expect(relaySpan?.spanContext().traceId).toBe(actionSpan.traceId);
    expect(relaySpan?.parentSpanContext?.spanId).toBe(actionSpan.spanId);
  });

  it('a second pass sends nothing more', async () => {
    await as(w1, (ctx) => candidates.findOrCreatePerson(ctx, person()));
    await relay()();
    expect(await relay()()).toEqual({ sent: 0, failed: 0 });
    expect(sent).toHaveLength(1);
  });
});

describe('Scenario: A rolled-back change sends nothing', () => {
  // SAFETY: mutation check: enqueue committed on its own (`commit` after its insert) -> this test failed (row left behind)
  it('a transaction that fails after the enqueue leaves no outbox row and no message', async () => {
    const before = (await rows()).length;
    await expect(
      as(w1, async (ctx) => {
        await candidates.findOrCreatePerson(ctx, person());
        throw new Error('approval failed after enqueue');
      }),
    ).rejects.toThrow('approval failed after enqueue');
    expect((await rows()).length).toBe(before);
    expect(await relay()()).toEqual({ sent: 0, failed: 0 });
  });
});

describe('Scenario: Service Bus is down', () => {
  it('the row stays unsent, is retried after its back-off, and is sent once Service Bus is back', async () => {
    let up = false;
    const flaky = relay({
      send: async (queue, envelope) => {
        if (!up) throw new Error('ServiceUnavailable');
        sent.push({ queue, envelope });
      },
    });
    const { personId } = await as(w1, (ctx) => candidates.findOrCreatePerson(ctx, person()));

    expect(await flaky()).toEqual({ sent: 0, failed: 1 });
    const [row] = await admin.execute<{ attempts: number; next_attempt_at: Date; sent_at: Date | null }>(
      sql`select attempts, next_attempt_at, sent_at from candidates.outbox where payload->>'personId' = ${personId}`,
    );
    expect(row).toMatchObject({ attempts: 1, sent_at: null });
    expect(new Date(row?.next_attempt_at ?? 0).getTime()).toBe(clock.getTime() + 1000);

    up = true;
    // Not due yet: the back-off holds it back even though Service Bus answers again.
    expect(await flaky()).toEqual({ sent: 0, failed: 0 });
    clock = new Date(clock.getTime() + 1000);
    expect(await flaky()).toEqual({ sent: 1, failed: 0 });
    expect(sent.map((s) => s.envelope.payload)).toEqual([{ personId }]);
  });
});

const visible = (workspaceId: string) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute<{ sent_at: string | null }>(sql`select sent_at from candidates.outbox`),
  );

describe('Scenario: Recovery drains the backlog (AIV-P1-706)', () => {
  it('rows stay unsent while sends fail, are then sent once each in order, and the app sees only its own workspace', async () => {
    await enqueueMany(3);
    let failing = 3;
    const flaky = relay({
      send: async (queue, envelope) => {
        if (failing > 0) throw Object.assign(new Error('ServiceBusError'), { code: 'ConnectionLost' });
        sent.push({ queue, envelope });
      },
    });
    for (let pass = 0; pass < 3; pass++) {
      expect(await flaky()).toEqual({ sent: 0, failed: 1 });
      failing--;
      clock = new Date(clock.getTime() + 60_000);
      expect((await rows()).filter((r) => r.sent_at === null)).toHaveLength(3);
    }
    expect(await flaky()).toEqual({ sent: 3, failed: 0 });
    expect(await flaky()).toEqual({ sent: 0, failed: 0 });
    expect(new Set(sent.map((s) => s.envelope.id)).size).toBe(3);
    // Row-level security is unchanged: W2 reads none of W1's events; W1 reads its own, all sent.
    expect(await visible(w2)).toHaveLength(0);
    expect((await visible(w1)).every((r) => r.sent_at !== null)).toBe(true);
  });
});

describe('Scenario: Service Bus is down, with a batch waiting', () => {
  // SAFETY: mutation check: removed the `break` after a refused send in relayOnce -> this test failed (three sends tried)
  it('stops at the first refused send and holds the rest of the batch back as long, unattempted', async () => {
    await enqueueMany(3);
    let tries = 0;
    const down = relay({
      send: async () => {
        tries++;
        throw new Error('ServiceUnavailable');
      },
    });
    expect(await down()).toEqual({ sent: 0, failed: 1 });
    expect(tries).toBe(1);
    const waiting = await admin.execute<{ attempts: number; next_attempt_at: Date }>(
      sql`select attempts, next_attempt_at from candidates.outbox where sent_at is null order by attempts desc`,
    );
    expect(waiting.map((r) => r.attempts)).toEqual([1, 0, 0]);
    expect(new Set(waiting.map((r) => new Date(r.next_attempt_at).getTime()))).toEqual(
      new Set([clock.getTime() + 1000]),
    );
  });
});

describe('An event type with no queue', () => {
  // SAFETY: mutation check: made an unmapped type stop the pass like a refused send -> this test failed (sent 0)
  it('fails alone and is retried, while the rest of the batch is sent', async () => {
    const Unmapped = { type: 'Unmapped.v1', payload: PersonCreatedV1.payload };
    await withWorkspace(app, w1, (tx) =>
      enqueue(tx, outbox, Unmapped, {
        workspaceId: w1,
        payload: { personId: uuidv7() },
        dedupeKey: `unmapped:${uuidv7()}`,
        occurredAt: new Date(NOW.getTime() - 1000),
      }),
    );
    await enqueueMany(2);
    expect(await relay()()).toEqual({ sent: 2, failed: 1 });
    expect(sent.map((s) => s.envelope.type)).toEqual(['PersonCreated.v1', 'PersonCreated.v1']);
  });
});

describe('Scenario: Two relay instances never double-send', () => {
  // SAFETY: mutation check: removed `.for('update', { skipLocked: true })` from the relay's claim -> this test failed (events sent twice)
  it('100 events across two relays are each sent exactly once, with the event id as message id', async () => {
    await enqueueMany(100);
    const ids = (await rows()).filter((r) => r.sent_at === null).map((r) => r.id);
    const slowSend: RelayPorts['send'] = async (queue, envelope) => {
      await sleep(2);
      sent.push({ queue, envelope });
    };
    const drain = async (db: Db) => {
      const once = relay({ db, send: slowSend, batchSize: 10 });
      while ((await once()).sent > 0);
    };
    await Promise.all(relayDbs.map(drain));

    expect(sent).toHaveLength(100);
    expect(sent.map((s) => s.envelope.id).toSorted()).toEqual(ids.toSorted());
    expect((await rows()).every((r) => r.sent_at !== null)).toBe(true);
  });

  // SAFETY: mutation check: replaced `{ skipLocked: true }` with a plain FOR UPDATE -> this test failed (the second relay waited)
  it('a relay does not wait for rows another relay has claimed; it sends the next ones', async () => {
    await enqueueMany(20);
    const held = Promise.withResolvers<void>();
    const claimed = Promise.withResolvers<void>();
    const first = relay({
      batchSize: 10,
      send: async () => {
        claimed.resolve();
        await held.promise;
      },
    })();
    await claimed.promise;

    const second = relay({ db: relayDbs[1] as Db, batchSize: 10 })();
    const outcome = await Promise.race([second, sleep(3000, 'blocked')]);
    held.resolve();
    expect(outcome).toEqual({ sent: 10, failed: 0 });
    expect(await first).toEqual({ sent: 10, failed: 0 });
    await second;
  });
});

describe('Outbox row-level security and roles (ADR-005)', () => {
  beforeAll(async () => {
    await as(w2, (ctx) => candidates.findOrCreatePerson(ctx, person()));
  });

  // SAFETY: mutation check: outbox_tenant_isolation USING (true) in 0002_outbox.sql -> this test failed (W1 saw W2's rows)
  it("the app in W1 reads only W1's events with no WHERE clause, and none with no workspace set", async () => {
    const seen = await withWorkspace(app, w1, (tx) => tx.select({ workspaceId: outbox.workspaceId }).from(outbox));
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen.map((r) => r.workspaceId))).toEqual(new Set([w1]));
    expect(await app.select().from(outbox)).toEqual([]);
  });

  // SAFETY: mutation check: removed the REVOKE from 0003_outbox_grants.sql -> this test failed (the update ran)
  // SAFETY: mutation check: policy outbox_app_retention dropped -> this test failed (the unsent row was deleted)
  it('the app cannot mark or delete an event still to send, so it cannot suppress one', async () => {
    await enqueueMany(1);
    await expect(
      withWorkspace(app, w1, (tx) => tx.execute(sql`update candidates.outbox set sent_at = now()`)),
    ).rejects.toMatchObject({ code: '42501' });
    const unsent = async () => [...(await rows())].filter((r) => r.sent_at === null).length;
    await withWorkspace(app, w1, (tx) => tx.execute(sql`delete from candidates.outbox`));
    await withWorkspace(app, w1, (tx) => tx.execute(sql`update candidates.outbox set attempts = 99`));
    expect(await unsent()).toBe(1);
    expect([...(await rows())].find((r) => r.sent_at === null)?.attempts).toBe(0);
  });

  // SAFETY: mutation check: removed the policy outbox_relay_read from 0002_outbox.sql -> this test failed (the relay saw no rows)
  it("the relay, with no workspace set, reads every workspace's events", async () => {
    const seen = await (relayDbs[0] as Db).select({ workspaceId: outbox.workspaceId }).from(outbox);
    expect(new Set(seen.map((r) => r.workspaceId))).toEqual(new Set([w1, w2]));
  });

  // SAFETY: mutation check: granted aivera_relay SELECT on every candidates table and UPDATE on all outbox columns -> this test failed
  it('the relay reads no other table and changes nothing but the delivery columns', async () => {
    const relayDb = relayDbs[0] as Db;
    await expect(relayDb.execute(sql`select count(*) from candidates.person`)).rejects.toMatchObject({ code: '42501' });
    await expect(relayDb.execute(sql`update candidates.outbox set payload = '{}'`)).rejects.toMatchObject({
      code: '42501',
    });
    await expect(relayDb.execute(sql`delete from candidates.outbox`)).rejects.toMatchObject({ code: '42501' });
    await expect(relayDb.execute(sql`truncate candidates.outbox`)).rejects.toMatchObject({ code: '42501' });
    await expect(
      relayDb.insert(outbox).values({
        id: uuidv7(),
        workspaceId: w1,
        type: PersonCreatedV1.type,
        payload: {},
        dedupeKey: 'forged',
        occurredAt: NOW,
        nextAttemptAt: NOW,
      }),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

const parkedState = () =>
  admin.execute<{ attempts: number; parked_reason: string | null }>(
    sql`select attempts, parked_reason from candidates.outbox`,
  );
/** Passes far enough apart that every back-off has run out. */
const passes = async (count: number, overrides: Partial<RelayPorts>) => {
  const relayOnce = relay(overrides);
  for (let i = 0; i < count; i++) {
    clock = new Date(clock.getTime() + 10 * 60_000);
    await relayOnce();
  }
};

// AIV-P1-425: a stuck event is seen and parked, and retention never touches what was not sent.
describe('Scenario: A stuck event is seen, parked and never lost silently', () => {
  beforeEach(async () => {
    await admin.execute(sql`delete from candidates.outbox`);
    await admin.execute(sql`delete from candidates.inbox`);
  });
  const DAY = 24 * 60 * 60_000;
  // SAFETY: mutation check: `park` forced false in relay.ts -> this test failed (no reason, retried for ever)
  it('parks a row no queue takes after 10 attempts, lists it, and a requeue sends it', async () => {
    await enqueueMany(1);
    await passes(MAX_SEND_ATTEMPTS + 5, { queueFor: () => undefined });
    expect([...(await parkedState())]).toEqual([
      { attempts: MAX_SEND_ATTEMPTS, parked_reason: 'no queue for event type' },
    ]);
    expect(outboxReadings.parked.get('candidates')).toBe(1);

    const [event] = await withWorkspace(app, w1, (tx) => listParked(tx, ['candidates']));
    expect(event).toMatchObject({ type: PersonCreatedV1.type, reason: 'no queue for event type' });
    expect(await withWorkspace(app, w2, (tx) => listParked(tx, ['candidates']))).toEqual([]);
    const requeue = (workspace: string) =>
      withWorkspace(app, workspace, (tx) => requeueParked(tx, 'candidates', event?.id ?? '', clock));
    expect(await requeue(w2)).toBe(false);
    expect(await requeue(w1)).toBe(true);
    expect(await requeue(w1)).toBe(false);
    await passes(1, {});
    expect(sent).toHaveLength(1);
  });

  it('never parks a row for an outage, or a type waiting for a feature', async () => {
    await enqueueMany(1);
    const outage = Object.assign(new Error('down'), { retryable: true });
    await passes(MAX_SEND_ATTEMPTS + 2, { send: async () => Promise.reject(outage) });
    expect([...(await parkedState())][0]?.parked_reason).toBeNull();
    await passes(2, { queueFor: () => undefined, waits: new Set([PersonCreatedV1.type]) });
    expect([...(await parkedState())][0]?.parked_reason).toBeNull();
    expect(outboxReadings.oldest.get('candidates')).toBe(0);
  });

  // SAFETY: mutation check: parked whatever the error said about retrying -> this test failed
  it('parks only on a refusal that says no retry changes it, not on an identity or abort error', async () => {
    await enqueueMany(1);
    const identity = Object.assign(new Error('no token'), { name: 'CredentialUnavailableError' });
    await passes(MAX_SEND_ATTEMPTS + 2, { send: async () => Promise.reject(identity) });
    expect([...(await parkedState())][0]?.parked_reason).toBeNull();
    const refused = Object.assign(new Error('too large'), { retryable: false });
    await passes(1, { send: async () => Promise.reject(refused) });
    expect([...(await parkedState())][0]?.parked_reason).toBe('send refused');
  });

  // SAFETY: mutation check: dropped the requeuable check in the relay -> this test failed
  it('never parks an account outbox, which nothing can requeue from', async () => {
    const billing = outboxTable(pgSchema('billing'));
    await admin.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.candidate_account_id', ${uuidv7()}, true)`);
      await enqueue(tx, billing, PersonCreatedV1, {
        workspaceId: w1,
        payload: { personId: uuidv7() },
        dedupeKey: 'account-event',
        occurredAt: NOW,
      });
    });
    await passes(MAX_SEND_ATTEMPTS + 2, { schemas: ['billing'], queueFor: () => undefined });
    const [row] = await admin.execute(sql`select attempts, parked_reason from billing.outbox`);
    expect(row).toEqual({ attempts: MAX_SEND_ATTEMPTS + 2, parked_reason: null });
    expect(outboxReadings.oldest.get('billing')).toBeGreaterThan(0);
    await admin.execute(sql`delete from billing.outbox`);
  });

  it('reports the age of the oldest due event, and nothing for a send delayed on purpose', async () => {
    await enqueueMany(1);
    await passes(1, { queueFor: () => undefined });
    expect(outboxReadings.oldest.get('candidates')).toBe((clock.getTime() - NOW.getTime()) / 1000);
    await admin.execute(sql`update candidates.outbox set attempts = 0,
      next_attempt_at = ${new Date(clock.getTime() + DAY).toISOString()}`);
    await passes(1, {});
    expect(outboxReadings.oldest.get('candidates')).toBe(0);
  });

  // SAFETY: mutation check: policy outbox_app_retention dropped and the age filter removed -> this test failed
  it('prunes only long-sent rows and old inbox rows, keeping the keys a sweep asks about again', async () => {
    await enqueueMany(5);
    const ids = [...(await rows())].map((r) => r.id);
    const [old, recent, unsent, stuck, sweep] = ids;
    const longAgo = new Date(Date.now() - 15 * DAY).toISOString();
    await admin.execute(sql`update candidates.outbox set sent_at = ${longAgo} where id in (${old}, ${sweep})`);
    await admin.execute(sql`update candidates.outbox set dedupe_key = 'repository-reread:a:b:v1' where id = ${sweep}`);
    await admin.execute(sql`update candidates.outbox set sent_at = now() where id = ${recent}`);
    await admin.execute(sql`update candidates.outbox set parked_reason = 'send refused' where id = ${stuck}`);
    await admin.execute(sql`insert into candidates.inbox (consumer, message_id, workspace_id, handled_at) values
      ('t.old', ${uuidv7()}, ${w1}, ${new Date(Date.now() - 31 * DAY).toISOString()}),
      ('t.new', ${uuidv7()}, ${w1}, ${new Date(Date.now() - 3 * DAY).toISOString()})`);
    const schemas = { outboxes: ['candidates'], inboxes: ['candidates'] };
    expect(await withWorkspace(app, w2, (tx) => pruneMessages(tx, schemas, new Date()))).toEqual({
      outbox: 0,
      inbox: 0,
    });
    expect(await withWorkspace(app, w1, (tx) => pruneMessages(tx, schemas, new Date()))).toEqual({
      outbox: 1,
      inbox: 1,
    });
    expect([...(await rows())].map((r) => r.id).toSorted()).toEqual([recent, unsent, stuck, sweep].toSorted());
    // The database holds the line even for a delete with no condition at all.
    await withWorkspace(app, w1, (tx) => tx.execute(sql`delete from candidates.outbox`));
    expect([...(await rows())]).toHaveLength(4);
  });
});
