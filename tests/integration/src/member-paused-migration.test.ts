import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-212: migration 0031 allows the member status `paused`. Expand only (ADR-004 point 3): it applies on the schema
// before it, and the image before it, which this release may be rolled back to, still reads and writes its members.
// Stored as the non-superuser aivera_migrator, for whom row-level security is forced. Synthetic ids only.
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const migrations = join(import.meta.dirname, '../../../modules/workspaces/src/infrastructure/migrations');
const id = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [GULF, AYESHA, OLIVIA, KARIM] = [id(1), id(10), id(11), id(12)];

let container: StartedPostgreSqlContainer;
let migrator: Db;
let before: string;

const run = (folder: string) =>
  migrate(migrator, { migrationsFolder: folder, migrationsSchema: 'migrations', migrationsTable: 'workspaces' });
const inGulf = <T>(work: (tx: Parameters<Parameters<Db['transaction']>[0]>[0]) => Promise<T>) =>
  migrator.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.workspace_id', ${GULF}, true)`);
    return work(tx);
  });
const add = (userId: string, role: string) =>
  inGulf((tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${GULF}, ${userId}, ${role}, 'active')`,
    ),
  );
const setStatus = (userId: string, status: string) =>
  inGulf((tx) => tx.execute(sql`update workspaces.member set status = ${status} where user_id = ${userId}`));

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  const admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await admin.$client.end();
  migrator = createDb(
    `postgres://aivera_migrator:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`,
    { max: 1 },
  );
  before = mkdtempSync(join(tmpdir(), 'workspaces-0030-'));
  cpSync(migrations, before, { recursive: true });
  const journal = JSON.parse(readFileSync(join(before, 'meta', '_journal.json'), 'utf8')) as {
    entries: { idx: number }[];
  };
  journal.entries = journal.entries.filter((e) => e.idx <= 30);
  writeFileSync(join(before, 'meta', '_journal.json'), JSON.stringify(journal));
});

afterAll(async () => {
  await migrator?.$client.end();
  if (before) rmSync(before, { recursive: true, force: true });
  await container?.stop();
});

describe('Migration 0031 is expand-only', () => {
  it('applies on the schema before it, and the previous image reads a team with a paused person', async () => {
    await run(before);
    await inGulf((tx) =>
      tx.execute(sql`insert into workspaces.workspace (id, name, company, hiring_focus, synthetic)
        values (${GULF}, 'Synthetic', 'Synthetic', 'several', true)`),
    );
    await add(AYESHA, 'admin');
    await add(OLIVIA, 'recruiter');
    await expect(setStatus(OLIVIA, 'paused')).rejects.toMatchObject({ constraint: 'member_status_check' });

    await run(migrations);

    await setStatus(OLIVIA, 'paused');
    // As the previous image reads: it asks for 'active' to let someone in and to notify them, so she is refused.
    const active = await inGulf((tx) =>
      tx.execute<{ user_id: string }>(sql`select user_id from workspaces.member where status = 'active'`),
    );
    expect([...active].map((m) => m.user_id)).toEqual([AYESHA]);
    // And it still writes the three statuses it knows, on her row too.
    await add(KARIM, 'recruiter');
    await setStatus(OLIVIA, 'removed');
    await setStatus(OLIVIA, 'active');
    await expect(setStatus(OLIVIA, 'asleep')).rejects.toMatchObject({ constraint: 'member_status_check' });
  });
});
