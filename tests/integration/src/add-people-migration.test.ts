import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-209: migration 0030 adds the inviter's words and the send's key to an invitation. Expand only (ADR-004 point
// 3): an invitation stored before it is untouched, and the image before it still stores one its own way. Stored as the
// non-superuser aivera_migrator, for whom row-level security is forced. Synthetic ids only.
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
const [GULF, AYESHA] = [id(1), id(10)];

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
/** An invitation as the image before 0030 stores it: it names neither new column. */
const oldInsert = (n: number, email: string) =>
  inGulf((tx) =>
    tx.execute(sql`insert into workspaces.invitation (id, workspace_id, email, role, token_hash, invited_by, expires_at)
      values (${id(n)}, ${GULF}, ${email}, 'recruiter', ${`hash-${n}`}, ${AYESHA}, now())`),
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  const admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await admin.$client.end();
  migrator = createDb(
    `postgres://aivera_migrator:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`,
    { max: 1 },
  );
  // The workspaces migrations as they were before this ticket: 0000 to 0029.
  before = mkdtempSync(join(tmpdir(), 'workspaces-0029-'));
  cpSync(migrations, before, { recursive: true });
  const journal = JSON.parse(readFileSync(join(before, 'meta', '_journal.json'), 'utf8')) as {
    entries: { idx: number }[];
  };
  journal.entries = journal.entries.filter((e) => e.idx <= 29);
  writeFileSync(join(before, 'meta', '_journal.json'), JSON.stringify(journal));
});

afterAll(async () => {
  await migrator?.$client.end();
  if (before) rmSync(before, { recursive: true, force: true });
  await container?.stop();
});

describe('Migration 0030 is expand-only', () => {
  it('applies on the schema before it: old invitations stay as they were, and the previous image still stores one', async () => {
    await run(before);
    await inGulf((tx) =>
      tx.execute(sql`insert into workspaces.workspace (id, name, company, hiring_focus, synthetic)
        values (${GULF}, 'Synthetic', 'Synthetic', 'several', true)`),
    );
    await oldInsert(100, 'hana@example.com');
    await oldInsert(101, 'bilal@example.com');

    await run(migrations);

    // Two old rows with no key do not collide on the new unique index, and a third is stored the old way.
    await oldInsert(102, 'hana@example.com');
    const rows = await inGulf((tx) =>
      tx.execute<{ email: string; words: string | null; request_key: string | null }>(
        sql`select email, words, request_key from workspaces.invitation order by id`,
      ),
    );
    expect([...rows].map((row) => ({ ...row }))).toEqual([
      { email: 'hana@example.com', words: null, request_key: null },
      { email: 'bilal@example.com', words: null, request_key: null },
      { email: 'hana@example.com', words: null, request_key: null },
    ]);
  });
});
