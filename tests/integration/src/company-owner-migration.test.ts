import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-206 (ADR-029 point 10), release 1: migration 0028 allows the `owner` role and one active owner per workspace,
// and makes nobody an owner (ADR-004 point 3: the previous image must run on it unchanged). The members are stored on
// the migrations before it, as the non-superuser aivera_migrator, for whom row-level security is forced like for
// everyone; then 0028 runs on them. Release 2: migration 0039 then makes each workspace's earliest active admin its
// owner, and leaves a workspace that already has one. Synthetic ids only.
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const migrations = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'modules',
  'workspaces',
  'src',
  'infrastructure',
  'migrations',
);
const id = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [GULF, NORTHWIND, NO_ADMIN, HARBOUR] = [id(1), id(2), id(3), id(4)];
const [TARIQ, SANA] = [id(41), id(42)];
// Gulf Talent Partners: a removed admin who was there first, then Omar Agency, then Yara R, a recruiter and an interviewer.
const [GONE, OMAR, YARA, RANA, LINA] = [id(10), id(11), id(12), id(13), id(14)];
// Northwind: two admins added in the same instant (the lower user id wins) and a hiring owner. The third has no active admin.
// Harbour already has an owner, made by a hand-over while release 1 was live, and an admin who joined before her.
const [NADIA, ZAID, HUDA, SOLO, INVITED] = [id(21), id(22), id(23), id(31), id(32)];
const MEMBERS: [string, string, string, string, string][] = [
  [GULF, GONE, 'admin', 'removed', '2026-01-01'],
  [GULF, YARA, 'admin', 'active', '2026-03-01'],
  [GULF, OMAR, 'admin', 'active', '2026-02-01'],
  [GULF, RANA, 'recruiter', 'active', '2026-01-15'],
  [GULF, LINA, 'interviewer', 'active', '2026-01-20'],
  [NORTHWIND, ZAID, 'admin', 'active', '2026-04-01'],
  [NORTHWIND, NADIA, 'admin', 'active', '2026-04-01'],
  [NORTHWIND, HUDA, 'hiring_owner', 'active', '2026-03-01'],
  [NO_ADMIN, SOLO, 'recruiter', 'active', '2026-05-01'],
  [NO_ADMIN, INVITED, 'admin', 'invited', '2026-05-02'],
  [HARBOUR, TARIQ, 'admin', 'active', '2026-01-01'],
  [HARBOUR, SANA, 'admin', 'active', '2026-06-01'],
];
const WORKSPACES = [GULF, NORTHWIND, NO_ADMIN, HARBOUR];

let container: StartedPostgreSqlContainer;
let migrator: Db;
let before: string;
let expanded: string;

const run = (folder: string) =>
  migrate(migrator, { migrationsFolder: folder, migrationsSchema: 'migrations', migrationsTable: 'workspaces' });
const inWorkspace = <T>(
  workspaceId: string,
  work: (tx: Parameters<Parameters<Db['transaction']>[0]>[0]) => Promise<T>,
) =>
  migrator.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`);
    return work(tx);
  });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  const admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await admin.$client.end();
  migrator = createDb(
    `postgres://aivera_migrator:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`,
    { max: 1 },
  );
  // The workspaces migrations as they were before the owner role: 0000 to 0027.
  before = mkdtempSync(join(tmpdir(), 'workspaces-0027-'));
  cpSync(migrations, before, { recursive: true });
  const journal = JSON.parse(readFileSync(join(before, 'meta', '_journal.json'), 'utf8')) as {
    entries: { idx: number }[];
  };
  const upTo = (folder: string, idx: number) =>
    writeFileSync(
      join(folder, 'meta', '_journal.json'),
      JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= idx) }),
    );
  upTo(before, 27);
  // And as release 1 left them: 0000 to 0028.
  expanded = mkdtempSync(join(tmpdir(), 'workspaces-0028-'));
  cpSync(migrations, expanded, { recursive: true });
  upTo(expanded, 28);
});

afterAll(async () => {
  await migrator?.$client.end();
  for (const folder of [before, expanded]) if (folder) rmSync(folder, { recursive: true, force: true });
  await container?.stop();
});

const roles = async (workspaceId: string) =>
  Object.fromEntries(
    (
      await inWorkspace(workspaceId, (tx) =>
        tx.execute<{ user_id: string; role: string; status: string }>(
          sql`select user_id, role, status from workspaces.member order by user_id`,
        ),
      )
    ).map((m) => [m.user_id, `${m.role} ${m.status}`]),
  );

describe('Migration 0028 is expand-only: it allows an owner and makes none', () => {
  // SAFETY: mutation check: put the per-workspace backfill back at the end of 0028 -> this test failed (Omar, Nadia
  // became owners, which the previous image cannot authorise)
  it('leaves every member of every workspace as they were', async () => {
    await run(before);
    for (const workspaceId of WORKSPACES)
      await inWorkspace(workspaceId, async (tx) => {
        await tx.execute(sql`insert into workspaces.workspace (id, name, company, hiring_focus, synthetic)
          values (${workspaceId}, 'Synthetic', 'Synthetic', 'several', true)`);
        await tx.execute(
          sql`insert into workspaces.directory (workspace_id, created_at) values (${workspaceId}, now())`,
        );
        for (const [workspace, userId, role, status, createdAt] of MEMBERS.filter((m) => m[0] === workspaceId))
          await tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status, created_at)
            values (${workspace}, ${userId}, ${role}, ${status}, ${createdAt}::timestamptz)`);
      });

    await run(expanded);

    for (const workspaceId of WORKSPACES)
      expect(await roles(workspaceId)).toEqual(
        Object.fromEntries(MEMBERS.filter((m) => m[0] === workspaceId).map((m) => [m[1], `${m[2]} ${m[3]}`])),
      );
  });
});

describe('Scenario: Existing workspaces get an owner (migration 0039)', () => {
  // SAFETY: mutation check: removed `PERFORM set_config('app.workspace_id', target::text, true);` from 0039 -> this test
  // failed (row-level security hid every member from the update, so no workspace got an owner)
  // SAFETY: mutation check: removed `AND "status" = 'active'` from 0039's first subquery -> this test failed (the removed
  // admin was picked, so Gulf got no active owner)
  // SAFETY: mutation check: removed the NOT EXISTS clause from 0039 -> this test failed (the migration stopped on
  // member_one_owner, trying to make Tariq a second owner of Harbour)
  it("makes each workspace's earliest active admin its owner, from its own members only, and changes nobody else", async () => {
    // While release 1 was live, Sana became Harbour's owner by a hand-over.
    await inWorkspace(HARBOUR, (tx) =>
      tx.execute(
        sql`update workspaces.member set role = 'owner' where workspace_id = ${HARBOUR} and user_id = ${SANA}`,
      ),
    );

    await run(migrations);

    expect(await roles(GULF)).toEqual({
      [GONE]: 'admin removed',
      [OMAR]: 'owner active',
      [YARA]: 'admin active',
      [RANA]: 'recruiter active',
      [LINA]: 'interviewer active',
    });
    expect(await roles(NORTHWIND)).toEqual({
      [NADIA]: 'owner active',
      [ZAID]: 'admin active',
      [HUDA]: 'hiring_owner active',
    });
    // No active admin: no owner. Its first admin to join becomes the owner (company-owner.test.ts).
    expect(await roles(NO_ADMIN)).toEqual({ [SOLO]: 'recruiter active', [INVITED]: 'admin invited' });
    // Already has an owner: left as it is, though Tariq is the earlier admin.
    expect(await roles(HARBOUR)).toEqual({ [TARIQ]: 'admin active', [SANA]: 'owner active' });
  });

  it('run a second time, it changes nothing', async () => {
    const backfill = readFileSync(join(migrations, '0039_owner_backfill.sql'), 'utf8');
    await migrator.$client.unsafe(backfill);
    expect(await roles(GULF)).toMatchObject({ [OMAR]: 'owner active', [YARA]: 'admin active' });
    expect(await roles(HARBOUR)).toEqual({ [TARIQ]: 'admin active', [SANA]: 'owner active' });
  });

  // Pause is real (AIV-P2-212). The owner cannot be paused (`assertMayManage`), so "an active owner" in NOT EXISTS and in
  // `member_one_owner` is every owner; a paused admin is not who the data step looks for.
  // SAFETY: mutation check: removed `AND "status" = 'active'` from 0039's first subquery -> this test failed (the paused
  // admin was picked and then skipped by the outer WHERE, so the workspace got no owner)
  it('a paused admin is not made the owner: the earliest active admin is', async () => {
    const workspace = id(7);
    const [paused, active, later] = [id(71), id(72), id(73)];
    await inWorkspace(workspace, async (tx) => {
      await tx.execute(sql`insert into workspaces.workspace (id, name, company, hiring_focus, synthetic)
        values (${workspace}, 'Synthetic', 'Synthetic', 'several', true)`);
      await tx.execute(sql`insert into workspaces.directory (workspace_id, created_at) values (${workspace}, now())`);
      await tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status, created_at) values
        (${workspace}, ${paused}, 'admin', 'paused', '2026-01-01'), (${workspace}, ${active}, 'admin', 'active', '2026-02-01'),
        (${workspace}, ${later}, 'admin', 'active', '2026-03-01')`);
    });
    await migrator.$client.unsafe(readFileSync(join(migrations, '0039_owner_backfill.sql'), 'utf8'));
    expect(await roles(workspace)).toEqual({
      [paused]: 'admin paused',
      [active]: 'owner active',
      [later]: 'admin active',
    });
  });

  // N2 of the review: PostgreSQL re-checks only the outer WHERE after waiting for a row lock, never the subquery that
  // chose the admin, so the outer WHERE must say "an active admin" too.
  // SAFETY: mutation check: removed `AND "role" = 'admin' AND "status" = 'active'` from 0039's outer WHERE -> both rows
  // failed (the person just demoted, or removed, became the owner)
  it.each([
    ['demoted to recruiter', sql`role = 'recruiter'`, 'recruiter active'],
    ['removed', sql`status = 'removed'`, 'admin removed'],
  ])(
    'an admin %s while the data step waits is not made the owner: the workspace is skipped',
    async (how, change, left) => {
      const workspace = id(how === 'removed' ? 6 : 5);
      const [first, later] = [id(how === 'removed' ? 61 : 51), id(how === 'removed' ? 62 : 52)];
      await inWorkspace(workspace, async (tx) => {
        await tx.execute(sql`insert into workspaces.workspace (id, name, company, hiring_focus, synthetic)
        values (${workspace}, 'Synthetic', 'Synthetic', 'several', true)`);
        await tx.execute(sql`insert into workspaces.directory (workspace_id, created_at) values (${workspace}, now())`);
        await tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status, created_at) values
        (${workspace}, ${first}, 'admin', 'active', '2026-01-01'), (${workspace}, ${later}, 'admin', 'active', '2026-02-01')`);
      });
      const backfill = readFileSync(join(migrations, '0039_owner_backfill.sql'), 'utf8');
      const other = createDb(
        `postgres://aivera_migrator:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`,
        { max: 1 },
      );
      let ran: Promise<unknown> | undefined;
      try {
        await other.transaction(async (tx) => {
          // A role change or a removal of the earliest admin, not yet committed.
          await tx.execute(sql`select set_config('app.workspace_id', ${workspace}, true)`);
          await tx.execute(
            sql`update workspaces.member set ${change} where workspace_id = ${workspace} and user_id = ${first}`,
          );
          ran = migrator.$client.unsafe(backfill);
          ran.catch(() => {}); // awaited below
          for (let i = 0; ; i++) {
            const waiting = await tx.execute(sql`select 1 from pg_stat_activity where wait_event_type = 'Lock'`);
            if (waiting.length) break;
            if (i > 200) throw new Error('the data step never waited on the row');
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
        });
      } finally {
        await other.$client.end();
      }
      await ran;
      expect(await roles(workspace)).toEqual({ [first]: left, [later]: 'admin active' });
    },
  );

  // SAFETY: mutation check: removed the CREATE UNIQUE INDEX "member_one_owner" statement from 0028 -> this test failed
  // (the second owner was stored)
  it('the database then refuses a second active owner in a workspace, and allows one in another', async () => {
    const promote = (userId: string) =>
      inWorkspace(GULF, (tx) =>
        tx.execute(
          sql`update workspaces.member set role = 'owner' where workspace_id = ${GULF} and user_id = ${userId}`,
        ),
      );
    const second = promote(YARA);
    await expect(second).rejects.toThrow(expect.objectContaining({ constraint: 'member_one_owner' }));
    // A removed member who was the owner does not hold the place.
    await inWorkspace(NO_ADMIN, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${NO_ADMIN}, ${id(33)}, 'owner', 'removed'), (${NO_ADMIN}, ${id(34)}, 'owner', 'active')`),
    );
  });

  it('nobody can be invited as the owner: the invitation table refuses the role', async () => {
    const invited = inWorkspace(GULF, (tx) =>
      tx.execute(sql`insert into workspaces.invitation (id, workspace_id, email, role, token_hash, invited_by, expires_at)
        values (${id(90)}, ${GULF}, 'yara@example.com', 'owner', 'synthetic-hash', ${OMAR}, now() + interval '7 days')`),
    );
    await expect(invited).rejects.toThrow(expect.objectContaining({ constraint: 'invitation_role_check' }));
  });
});
