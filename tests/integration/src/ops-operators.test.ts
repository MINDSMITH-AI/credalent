import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import { OperatorError, type OperatorTeamContract } from '@credalent/ops';
import { createOperatorTeam } from '@credalent/ops/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// AIV-P2-198 (ADR-029 points 1 to 4): the operator team with a role each, against real PostgreSQL as the non-owner
// aivera_app role. Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PIA = user(9);
const PIA_EMAIL = 'pia.platform@example.com';
const THEO_EMAIL = 'theo.platform@example.com';
const RANIA_EMAIL = 'rania.k@example.com';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let team: OperatorTeamContract;
let configured: Set<string>;
let now: Date;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const platformLog = () =>
  admin.execute<{ action: string; actor_id: string; subject_id: string; before: unknown; after: unknown; row: string }>(
    sql`select action, actor_id, subject_id, before, after, e::text as row from audit.platform_entry e order by e.ctid`,
  );
const refusal = (code: string) => (error: unknown) => error instanceof OperatorError && error.code === code;
const add = (email: string, role: Parameters<OperatorTeamContract['add']>[0]['role'], lastDay: string | null = null) =>
  team.add({ actorId: PIA, email, role, lastDay });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  team = createOperatorTeam(
    app,
    createAudit(app, () => now),
    { configuredOwners: () => configured, now: () => now },
  );
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  configured = new Set([PIA_EMAIL, THEO_EMAIL]);
  now = new Date('2026-12-26T09:00:00.000Z');
  await admin.execute(sql`delete from ops.operator`);
});

describe("today's operators become Owners", () => {
  it('an email in PLATFORM_OPERATOR_EMAILS is an Owner with an empty table, and gets a row at sign-in', async () => {
    expect(await team.roleOf(PIA_EMAIL)).toBe('owner');
    expect(await team.signedIn({ email: PIA_EMAIL, userId: PIA, mfaAt: now })).toBe(true);
    expect(
      await admin.execute(
        sql`select role, user_id, mfa_at = ${now.toISOString()}::timestamptz as proven from ops.operator`,
      ),
    ).toEqual([{ role: 'owner', user_id: PIA, proven: true }]);
    expect(await team.signedIn({ email: 'nadia@example.com', userId: user(1), mfaAt: now })).toBe(false);
    expect(await team.roleOf('nadia@example.com')).toBeNull();
  });

  it('a configured Owner stays an Owner whatever the table says, and cannot be changed here', async () => {
    await team.signedIn({ email: PIA_EMAIL, userId: PIA, mfaAt: null });
    const [row] = await admin.execute<{ id: string }>(sql`select id from ops.operator`);
    await admin.execute(sql`update ops.operator set role = 'support', paused = true`);
    expect(await team.roleOf(PIA_EMAIL)).toBe('owner');
    for (const change of [{ role: 'admin' as const }, { paused: false }])
      await expect(team.change({ actorId: PIA, operatorId: row?.id ?? '', ...change })).rejects.toSatisfy(
        refusal('configured_owner'),
      );
    await expect(team.remove({ actorId: PIA, operatorId: row?.id ?? '' })).rejects.toSatisfy(
      refusal('configured_owner'),
    );
  });
});

describe('emailsWhoMay (AIV-P2-187): whom a support request can be passed to', () => {
  it('names the configured Owners and the active team with the right, and nobody paused, ended or with another role', async () => {
    await add(RANIA_EMAIL, 'support');
    await add('sales@example.com', 'sales');
    await add('ended@example.com', 'support', '2026-12-25');
    const paused = await add('paused@example.com', 'support');
    await team.change({ actorId: PIA, operatorId: paused, paused: true });
    await team.signedIn({ email: THEO_EMAIL, userId: user(10), mfaAt: now });
    const may = async () => (await team.emailsWhoMay('support.answer')).toSorted();
    expect(await may()).toEqual([PIA_EMAIL, RANIA_EMAIL, THEO_EMAIL]);
    configured = new Set([PIA_EMAIL]);
    expect(await may()).toEqual([PIA_EMAIL, RANIA_EMAIL]);
    configured = new Set();
    expect(await may()).toEqual([]);
  });
});

describe('taking an email off the configured list ends their access', () => {
  // SAFETY: mutation check: removed the `!row.fromConfig` condition from roleOf -> this test failed (Theo was still an Owner)
  it("a configured Owner's own row gives nothing once they are unlisted, and does not count as an Owner", async () => {
    await team.signedIn({ email: THEO_EMAIL, userId: user(10), mfaAt: now });
    const sami = await add('sami.d@example.com', 'owner');
    configured = new Set([PIA_EMAIL]);
    expect(await team.roleOf(THEO_EMAIL)).toBeNull();
    expect(await team.signedIn({ email: THEO_EMAIL, userId: user(10), mfaAt: now })).toBe(false);
    // Pia and Sami are the two Owners now: Theo's left-over row is not a third.
    await expect(team.change({ actorId: PIA, operatorId: sami, paused: true })).rejects.toSatisfy(
      refusal('two_owners'),
    );
  });

  it('they can be added to the team again, with the role they are given', async () => {
    await team.signedIn({ email: THEO_EMAIL, userId: user(10), mfaAt: now });
    configured = new Set([PIA_EMAIL]);
    await add(THEO_EMAIL, 'view_only');
    expect(await team.roleOf(THEO_EMAIL)).toBe('view_only');
  });
});

describe('a role is read on every request', () => {
  it('the next read after a change answers the new role', async () => {
    const rania = await add(RANIA_EMAIL, 'support');
    expect(await team.roleOf(RANIA_EMAIL)).toBe('support');
    await team.change({ actorId: PIA, operatorId: rania, role: 'quality' });
    expect(await team.roleOf(RANIA_EMAIL)).toBe('quality');
  });

  // SAFETY: mutation check: made roleOf return row.role without activeRole -> the paused and last-day cases failed
  it('fails closed: paused, past the last day, removed', async () => {
    const rania = await add(RANIA_EMAIL, 'support', '2027-01-31');
    await team.change({ actorId: PIA, operatorId: rania, paused: true });
    expect(await team.roleOf(RANIA_EMAIL)).toBeNull();
    expect(await team.signedIn({ email: RANIA_EMAIL, userId: user(20), mfaAt: now })).toBe(false);
    await team.change({ actorId: PIA, operatorId: rania, paused: false });
    now = new Date('2027-01-31T20:00:00.000Z');
    expect(await team.roleOf(RANIA_EMAIL)).toBe('support');
    now = new Date('2027-02-01T00:00:00.000Z');
    expect(await team.roleOf(RANIA_EMAIL)).toBeNull();
    await team.remove({ actorId: PIA, operatorId: rania });
    now = new Date('2026-12-26T09:00:00.000Z');
    expect(await team.roleOf(RANIA_EMAIL)).toBeNull();
  });

  // SAFETY: mutation check: removed the `configured.size === 0` return in roleOf -> this test failed (Rania was support)
  it('an unset, empty or invalid list lets nobody in, even with rows', async () => {
    await add(RANIA_EMAIL, 'support');
    configured = new Set();
    expect(await team.roleOf(RANIA_EMAIL)).toBeNull();
    expect(await team.roleOf(PIA_EMAIL)).toBeNull();
    expect(await team.signedIn({ email: RANIA_EMAIL, userId: user(20), mfaAt: now })).toBe(false);
  });
});

describe('never fewer than two Owners', () => {
  // SAFETY: mutation check: removed the keepTwoOwners() call in change -> this test failed
  it('refuses to pause, demote or remove one of exactly two', async () => {
    configured = new Set([PIA_EMAIL]);
    const sami = await add('sami.d@example.com', 'owner');
    await expect(team.change({ actorId: PIA, operatorId: sami, paused: true })).rejects.toSatisfy(
      refusal('two_owners'),
    );
    await expect(team.change({ actorId: PIA, operatorId: sami, role: 'admin' })).rejects.toSatisfy(
      refusal('two_owners'),
    );
    await expect(team.remove({ actorId: PIA, operatorId: sami })).rejects.toSatisfy(refusal('two_owners'));
    expect(await team.roleOf('sami.d@example.com')).toBe('owner');
  });

  it('an Owner has no last day', async () => {
    await expect(add('sami.d@example.com', 'owner', '2027-01-31')).rejects.toSatisfy(refusal('owner_no_last_day'));
    const lina = await add('lina.h@example.com', 'admin', '2027-01-31');
    await expect(team.change({ actorId: PIA, operatorId: lina, role: 'owner' })).rejects.toSatisfy(
      refusal('owner_no_last_day'),
    );
  });

  // SAFETY: mutation check: removed `.for('update')` from lockOwners -> this test failed (both demotions succeeded)
  it('two changes sent at the same time do not both succeed', async () => {
    configured = new Set([PIA_EMAIL]);
    for (let round = 0; round < 5; round++) {
      await admin.execute(sql`delete from ops.operator`);
      const sami = await add('sami.d@example.com', 'owner');
      const dana = await add('dana.a@example.com', 'owner');
      const results = await Promise.allSettled([
        team.change({ actorId: PIA, operatorId: sami, role: 'admin' }),
        team.remove({ actorId: PIA, operatorId: dana }),
      ]);
      expect(results.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
      expect(results.find((r) => r.status === 'rejected')?.reason).toSatisfy(refusal('two_owners'));
    }
  });
});

describe('the change is audited without the email', () => {
  it('records who, the opaque target id, the old role and the new role', async () => {
    const before = (await platformLog()).length;
    const rania = await add(RANIA_EMAIL, 'support');
    await team.change({ actorId: PIA, operatorId: rania, role: 'quality' });
    await team.remove({ actorId: PIA, operatorId: rania });
    const entries = (await platformLog()).slice(before);
    expect(
      entries.map(({ action, actor_id, subject_id, before: b, after: a }) => [action, actor_id, subject_id, b, a]),
    ).toEqual([
      ['operator.added', PIA, rania, null, { operatorRole: 'support', operatorPaused: false }],
      [
        'operator.changed',
        PIA,
        rania,
        { operatorRole: 'support', operatorPaused: false },
        { operatorRole: 'quality', operatorPaused: false },
      ],
      ['operator.removed', PIA, rania, { operatorRole: 'quality', operatorPaused: false }, null],
    ]);
    // No address at all: an entry holds ids, the role, the pause and the last day only.
    expect(entries.some((e) => e.row.includes('@'))).toBe(false);
  });

  it('a refused change writes nothing', async () => {
    const before = (await platformLog()).length;
    await add(RANIA_EMAIL, 'support');
    await expect(add(RANIA_EMAIL, 'sales')).rejects.toSatisfy(refusal('already_on_team'));
    await expect(team.change({ actorId: PIA, operatorId: user(99), role: 'sales' })).rejects.toSatisfy(
      refusal('not_found'),
    );
    expect(await platformLog()).toHaveLength(before + 1);
  });
});

// AIV-P2-201: the team list's read.
describe('the team list', () => {
  it('lists each person with role and second factor; a configured Owner is an Owner even before signing in', async () => {
    await team.signedIn({ email: PIA_EMAIL, userId: PIA, mfaAt: now });
    await add(RANIA_EMAIL, 'support', '2027-01-31');
    expect(
      (await team.list()).map((m) => [
        m.email,
        m.role,
        m.userId,
        m.mfaAt?.toISOString() ?? null,
        m.lastDay,
        m.configured,
      ]),
    ).toEqual([
      [PIA_EMAIL, 'owner', PIA, now.toISOString(), null, true],
      [RANIA_EMAIL, 'support', null, null, '2027-01-31', false],
      [THEO_EMAIL, 'owner', null, null, null, true],
    ]);
  });

  // SAFETY: mutation check: removed the `configured.has(row.email) || !row.fromConfig` filter from list -> this test failed
  it("a configured Owner's row shows only while the list names them, and nobody is listed without a list", async () => {
    await team.signedIn({ email: PIA_EMAIL, userId: PIA, mfaAt: now });
    configured = new Set([THEO_EMAIL, 'sami.d@example.com']);
    expect((await team.list()).map((m) => m.email)).toEqual([THEO_EMAIL, 'sami.d@example.com']);
    configured = new Set();
    expect(await team.list()).toEqual([]);
  });
});
