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
// everyone; then 0028 runs on them. Synthetic ids only.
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
const [GULF, NORTHWIND, NO_ADMIN] = [id(1), id(2), id(3)];
// Gulf Talent Partners: a removed admin who was there first, then Omar Agency, then Yara R, a recruiter and an interviewer.
const [GONE, OMAR, YARA, RANA, LINA] = [id(10), id(11), id(12), id(13), id(14)];
// Northwind: two admins added in the same instant (the lower user id wins) and a hiring owner. The third has no active admin.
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
];

let container: StartedPostgreSqlContainer;
let migrator: Db;
let before: string;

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
  journal.entries = journal.entries.filter((e) => e.idx <= 27);
  writeFileSync(join(before, 'meta', '_journal.json'), JSON.stringify(journal));
});

afterAll(async () => {
  await migrator?.$client.end();
  if (before) rmSync(before, { recursive: true, force: true });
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
    for (const workspaceId of [GULF, NORTHWIND, NO_ADMIN])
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

    await run(migrations);

    for (const workspaceId of [GULF, NORTHWIND, NO_ADMIN])
      expect(await roles(workspaceId)).toEqual(
        Object.fromEntries(MEMBERS.filter((m) => m[0] === workspaceId).map((m) => [m[1], `${m[2]} ${m[3]}`])),
      );
  });

  // SAFETY: mutation check: removed the CREATE UNIQUE INDEX "member_one_owner" statement from 0028 -> this test failed
  // (the second owner was stored)
  it('the database then refuses a second active owner in a workspace, and allows one in another', async () => {
    const promote = (userId: string) =>
      inWorkspace(GULF, (tx) =>
        tx.execute(
          sql`update workspaces.member set role = 'owner' where workspace_id = ${GULF} and user_id = ${userId}`,
        ),
      );
    await promote(OMAR);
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
