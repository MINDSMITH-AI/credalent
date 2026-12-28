import { inspect } from 'node:util';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, type Handler } from '@credalent/db/consumer';
import { createRelay } from '@credalent/db/relay';
import { EmailQueuedV1 } from '@credalent/notifications';
import { createEmailHandler, createNotifications, NOTIFICATIONS_QUEUE } from '@credalent/notifications/composition';
import { log } from '@credalent/observability';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { recheckReads } from './recheckReads.ts';

// AIV-P5-014 "Request a new role family from the website" against real PostgreSQL as aivera_app: the shipped public
// server action, the notifications module's team-inbox path in its reserved tenant (ADR-022), the relay as aivera_relay
// and the worker's send handler, ACS faked at the HTTP boundary. Synthetic visitor (personas.md).

const KEY = randomBytes(32).toString('base64');
const TEAM = 'team@credalent.example';
const NADIA = 'nadia.rahman@example.com';
const NOTE = 'We hire four actuaries a year in Dubai.';
const W1 = '0190d4a2-0000-7000-8000-000000000011';

// What apps/web's server action reads of the environment; the database and modules behind it are real.
const web = vi.hoisted(() => ({ db: (): unknown => null, outbound: 'on' }));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({
    APP_ENV: 'local',
    OUTBOUND: web.outbound,
    AUTH_URL: 'https://credalent.example',
    NOTIFICATIONS_ENCRYPTION_KEY: KEY,
    TEAM_INBOX: TEAM,
  }),
}));
vi.mock('../../../apps/web/src/server/db.ts', () => ({ getDb: () => web.db(), getSideDb: () => web.db() }));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({ getIdentity: () => null }));

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let relayDb: Db;
let acsCalls: Record<string, unknown>[];
type Result = { status: 'sent' | 'limited' | 'failed' } | { status: 'invalid'; fields: string[] };
let requestRoleFamily: (input: unknown) => Promise<Result>;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const teamMail = async () =>
  Number(
    (
      await admin.execute<{ n: number }>(
        sql`select count(*)::int as n from notifications.message where template = 'role-family-request'`,
      )
    )[0]?.n,
  );
const request = (overrides: Record<string, string> = {}) => ({
  name: 'Nadia Rahman',
  email: NADIA,
  role: 'Actuarial analyst',
  note: NOTE,
  website: '',
  ...overrides,
});

/** The notifications module at a given time, for the limit's window. */
const teamInbox = (now: Date) =>
  createNotifications({ encryptionKey: KEY, origin: 'https://credalent.example', synthetic: true, now: () => now });

/** One relay pass, and every envelope it sent handed to the worker's send handler. */
async function relayAndSend() {
  const sent: Envelope[] = [];
  await createRelay({
    db: relayDb,
    schemas: ['notifications'],
    queueFor: (type) => (type === EmailQueuedV1.type ? NOTIFICATIONS_QUEUE : undefined),
    send: async (_queue, envelope) => void sent.push(envelope),
    now: () => new Date(Date.now() + 1000),
  })();
  const handler = createEmailHandler({
    encryptionKey: KEY,
    recheck: recheckReads,
    acs: {
      endpoint: 'https://acs-aivera-dev.communication.azure.com',
      senderAddress: 'DoNotReply@credalent.example',
      token: async () => 'test-token',
      fetch: vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        acsCalls.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return Response.json({ id: `acs-${headers['operation-id']}`, status: 'Running' }, { status: 202 });
      }),
    },
  });
  const consumer = createConsumer({
    db: app,
    queue: NOTIFICATIONS_QUEUE,
    handlers: [handler as Handler<unknown>],
    now: () => new Date(),
  });
  for (const envelope of sent)
    await consumer.handle({
      body: envelope,
      deliveryCount: 1,
      complete: async () => undefined,
      abandon: async () => undefined,
      deadLetter: async () => undefined,
    });
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  relayDb = createDb(urlFor('aivera_relay'), { max: 1 });
  web.db = () => app;
  // A variable path: the app's own tsconfig checks the file, not this suite's.
  const path = join(import.meta.dirname, '../../../apps/web/src/features/marketing-home/services/requestRoleFamily.ts');
  ({ requestRoleFamily } = (await import(path)) as { requestRoleFamily: typeof requestRoleFamily });
});

beforeEach(async () => {
  await admin.execute(sql`delete from notifications.message where template = 'role-family-request'`);
  await admin.execute(sql`update notifications.outbox set sent_at = now() where sent_at is null`);
  await admin.execute(sql`delete from ops.role_request`);
  acsCalls = [];
});

afterAll(async () => {
  await Promise.all([app, admin, relayDb].map((db) => db?.$client.end()));
  await container?.stop();
});

/** What the console's list would hold (AIV-P5-016); the tests reuse one request, which is stored once while open. */
const stored = async () =>
  (await admin.execute<{ n: number }>(sql`select count(*)::int as n from ops.role_request`))[0]?.n;

describe('Feature: Request a new role family from the website', () => {
  it('Scenario: Requesting a role family: the visitor is thanked and the team inbox receives one email, replies going to them', async () => {
    expect(await requestRoleFamily(request())).toEqual({ status: 'sent' });
    // SAFETY: mutation check: removed the `store` line from the action -> this test failed
    expect(await stored()).toBe(1);
    await relayAndSend();
    expect(acsCalls).toHaveLength(1);
    expect(acsCalls[0]).toMatchObject({
      recipients: { to: [{ address: TEAM }] },
      replyTo: [{ address: NADIA }],
      content: { subject: 'A visitor asked for a new job family' },
    });
    expect(JSON.stringify(acsCalls[0])).toContain('Actuarial analyst');
  });

  it('Scenario: Validation: without a work email the request is refused naming the field, and nothing is queued', async () => {
    expect(await requestRoleFamily(request({ email: '' }))).toEqual({ status: 'invalid', fields: ['email'] });
    expect(await teamMail()).toBe(0);
  });

  // SAFETY: mutation check: removed the limit in queueTeamEmail (`if (false) return { limited: true, fromHash }`) -> this test failed (6th request sent)
  it('Scenario: Abuse: the 6th request from one address within an hour is refused, however the address is typed; another address is not', async () => {
    for (let i = 0; i < 5; i++)
      expect(await requestRoleFamily(request({ email: i % 2 ? NADIA.toUpperCase() : NADIA }))).toEqual({
        status: 'sent',
      });
    expect(await requestRoleFamily(request({ email: ` ${NADIA.toUpperCase()} ` }))).toEqual({ status: 'limited' });
    expect(await teamMail()).toBe(5);
    // The refused 6th added nothing: the two spellings of the address are the only two requests.
    const before = await stored();
    expect(await requestRoleFamily(request({ role: 'Stunt rigger' }))).toEqual({ status: 'limited' });
    expect(await stored()).toBe(before);
    expect(await requestRoleFamily(request({ email: 'layla.haddad@example.com' }))).toEqual({ status: 'sent' });
    expect(await teamMail()).toBe(6);
  });

  // SAFETY: mutation check: skipped the per-address advisory lock in queueTeamEmail -> this test failed (12 sent)
  it('twelve requests at once from one address queue five (the limit holds under concurrency)', async () => {
    const wide = createDb(urlFor('aivera_app'), { max: 12 });
    web.db = () => wide;
    const results = await Promise.all(Array.from({ length: 12 }, () => requestRoleFamily(request())));
    web.db = () => app;
    await wide.$client.end();
    expect(results.filter((r) => r.status === 'sent')).toHaveLength(5);
    expect(results.filter((r) => r.status === 'limited')).toHaveLength(7);
    expect(await teamMail()).toBe(5);
  });

  it('the window is an hour: an hour on, the address may send again', async () => {
    const at = new Date('2026-12-10T09:00:00.000Z');
    const data = { name: 'Nadia Rahman', email: NADIA, role: 'Actuarial analyst', note: null };
    for (let i = 0; i < 5; i++) await teamInbox(at).queueTeamEmail(app, { to: TEAM, data });
    expect(await teamInbox(new Date(at.getTime() + 59 * 60_000)).queueTeamEmail(app, { to: TEAM, data })).toMatchObject(
      {
        limited: true,
      },
    );
    expect(
      await teamInbox(new Date(at.getTime() + 61 * 60_000)).queueTeamEmail(app, { to: TEAM, data }),
    ).toHaveProperty('messageId');
  });

  it('Scenario: A bot fills the honeypot: it is thanked, and no email is queued or sent', async () => {
    expect(await requestRoleFamily(request({ website: 'https://spam.credalent.example' }))).toEqual({ status: 'sent' });
    expect(await requestRoleFamily({ website: 'x' })).toEqual({ status: 'sent' });
    expect(await teamMail()).toBe(0);
    expect(await stored()).toBe(0);
    await relayAndSend();
    expect(acsCalls).toHaveLength(0);
  });

  // SAFETY: mutation check: logged `parsed.request` in the action's catch -> this test failed (the whole error alone does not: query errors are redacted)
  it('a request that cannot be stored queues no email: one transaction', async () => {
    await admin.execute(sql`revoke insert on ops.role_request from aivera_app`);
    const lines: unknown[] = [];
    const spies = (['info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(log, level).mockImplementation(((...args: unknown[]) => void lines.push(args)) as never),
    );
    try {
      expect(await requestRoleFamily(request())).toEqual({ status: 'failed' });
      expect(await teamMail()).toBe(0);
      // An error's message and stack are not in its JSON, so read it as a log transport would.
      const logged = inspect(lines, { depth: 10 });
      expect(logged).toContain('role request failed');
      for (const personal of ['Nadia', 'nadia', 'Rahman', NOTE, 'Actuarial']) expect(logged).not.toContain(personal);
    } finally {
      for (const spy of spies) spy.mockRestore();
      await admin.execute(sql`grant insert on ops.role_request to aivera_app`);
    }
  });

  it('with sending off (the pilot) a request fails and nothing is queued', async () => {
    web.outbound = 'off';
    const result = await requestRoleFamily(request());
    web.outbound = 'on';
    expect(result).toEqual({ status: 'failed' });
    expect(await teamMail()).toBe(0);
    expect(await stored()).toBe(0);
  });

  // SAFETY: mutation check: queued team mail under W1 instead of the reserved tenant -> this test failed (a row read in W1)
  it('team-inbox mail lives in the reserved tenant: no workspace reads it, even with no filter but row-level security', async () => {
    await requestRoleFamily(request());
    const seen = await withWorkspace(app, W1, (tx) =>
      tx.execute<{ n: number }>(
        sql`select count(*)::int as n from notifications.message where sender_hash is not null`,
      ),
    );
    expect(seen[0]?.n).toBe(0);
    expect(await teamMail()).toBe(1);
  });

  it('Scenario: No personal data leaves the request: no log line holds the name, the email or the note', async () => {
    const lines: unknown[] = [];
    const spies = (['info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(log, level).mockImplementation(((...args: unknown[]) => void lines.push(args)) as never),
    );
    await requestRoleFamily(request());
    for (let i = 0; i < 5; i++) await requestRoleFamily(request());
    await requestRoleFamily(request({ website: 'x' }));
    await relayAndSend();
    for (const spy of spies) spy.mockRestore();
    const logged = JSON.stringify(lines);
    expect(lines.length).toBeGreaterThan(0);
    expect(logged).toContain('notifications.sender_hash');
    for (const personal of ['Nadia', 'nadia', 'Rahman', NOTE, 'Actuarial']) expect(logged).not.toContain(personal);
  });
});
