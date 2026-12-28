import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import { RoleRequestError, type RoleRequestsContract } from '@credalent/ops';
import { createRoleRequests } from '@credalent/ops/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

// AIV-P5-016: the website's role requests on real PostgreSQL as the non-owner aivera_app role. Synthetic.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-000000000009';
const DAY = 24 * 60 * 60_000;
const NADIA = {
  name: 'Nadia Rahman',
  email: 'nadia@example.com',
  role: 'Actuarial analyst',
  note: 'Two hires in March.',
};

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let requests: RoleRequestsContract;
let now = new Date('2026-12-01T09:00:00.000Z');

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const refusal = (code: string) => (error: unknown) => error instanceof RoleRequestError && error.code === code;
const entries = () =>
  admin.execute<{ action: string; actor_id: string; subject_id: string; note: string | null; row: string }>(
    sql`select action, actor_id, subject_id, note, e::text as row from audit.platform_entry e order by action`,
  );
const open = async () => (await requests.list('open', 1, 10)).rows;
const firstOpenId = async () => (await open())[0]?.id ?? '';

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  requests = createRoleRequests(
    app,
    createAudit(app, () => now),
    () => now,
  );
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

// The platform log is append-only, so each test reads its own entries by the request's id.
beforeEach(async () => {
  await admin.execute(sql`delete from ops.role_request`);
});

it('Scenario: a stored request is listed as open, and a retried send stores it once', async () => {
  await Promise.all([requests.store(NADIA), requests.store(NADIA)]);
  await requests.store(NADIA);
  const { counts, rows } = await requests.list('open', 1, 10);
  expect(counts).toEqual({ open: 1, handled: 0, declined: 0 });
  expect(rows).toEqual([{ ...NADIA, id: expect.any(String), status: 'open', receivedAt: now }]);
});

// SAFETY: mutation check: removed the `status = open` guard in `close` -> this test failed
it('Scenario: handled moves it and is audited with the operator and the request id, once', async () => {
  await requests.store(NADIA);
  const id = await firstOpenId();
  await requests.markHandled(id, PIA);
  await expect(requests.markHandled(id, PIA)).rejects.toSatisfy(refusal('not_open'));
  expect((await requests.list('handled', 1, 10)).counts).toEqual({ open: 0, handled: 1, declined: 0 });
  const mine = (await entries()).filter((e) => e.subject_id === id);
  expect(mine).toHaveLength(1);
  expect(mine[0]).toMatchObject({ action: 'role_request.handled', actor_id: PIA });
  // Scenario: no visitor data in the audit entry.
  expect(mine[0]?.row).not.toMatch(/nadia|Rahman|Two hires|Actuarial/i);
  // A handled request does not block the same words later.
  await requests.store(NADIA);
  expect(await open()).toHaveLength(1);
});

it('Scenario: declining needs a note of 10 characters, which the audit keeps', async () => {
  await requests.store(NADIA);
  const id = await firstOpenId();
  await expect(requests.decline(id, PIA, 'Too short')).rejects.toSatisfy(refusal('note_required'));
  expect(await open()).toHaveLength(1);
  await requests.decline(id, PIA, 'Not a role family we can judge on evidence yet');
  expect((await requests.list('declined', 1, 10)).rows).toHaveLength(1);
  expect((await entries()).filter((e) => e.subject_id === id)).toEqual([
    expect.objectContaining({
      action: 'role_request.declined',
      note: 'Not a role family we can judge on evidence yet',
    }),
  ]);
});

// SAFETY: mutation check: purged with a retention of 0 days -> this test failed
it('Scenario: the daily job deletes only requests older than 180 days, each audited by its id only', async () => {
  const today = new Date('2026-12-01T09:00:00.000Z');
  for (const [age, role] of [
    [181, 'Old'],
    [181, 'Old and handled'],
    [179, 'Recent'],
  ] as const) {
    now = new Date(today.getTime() - age * DAY);
    await requests.store({ ...NADIA, role });
  }
  now = today;
  const old = (await open()).filter((r) => r.role !== 'Recent');
  await requests.markHandled(old.find((r) => r.role === 'Old and handled')?.id ?? '', PIA);
  expect(await requests.purge()).toEqual({ expired: 2 });
  expect((await open()).map((r) => r.role)).toEqual(['Recent']);
  expect(await requests.purge()).toEqual({ expired: 0 });
  const expired = (await entries()).filter((e) => e.action === 'role_request.expired');
  expect(expired.map((e) => e.subject_id).toSorted()).toEqual(old.map((r) => r.id).toSorted());
  for (const entry of expired) expect(entry.row).not.toMatch(/nadia|Rahman|Two hires|Old/);
});

// SAFETY: mutation check: removed the REVOKE UPDATE in grants.sql -> this test failed
it('the app may change only a request’s decision, never its words', async () => {
  await requests.store(NADIA);
  await expect(app.execute(sql`update ops.role_request set email = 'x@example.com'`)).rejects.toThrow();
  await expect(app.execute(sql`truncate ops.role_request`)).rejects.toThrow();
});
