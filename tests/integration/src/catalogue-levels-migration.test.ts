import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-557: migration 0038 must not fail a deploy when an operator renamed a shipped competency or archived the QA
// job type: those rows keep empty levels and the version's reason says so. Synthetic catalogue text only.
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const repoRoot = join(import.meta.dirname, '..', '..', '..');
const migrations = join(repoRoot, 'modules', 'jobs', 'src', 'infrastructure', 'migrations');
const dbCli = join(repoRoot, 'packages', 'db', 'src', 'cli.ts');

let container: StartedPostgreSqlContainer;
let migrator: Db;
let before: string;

const migratorUrl = () =>
  `postgres://aivera_migrator:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  const admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await admin.$client.end();
  migrator = createDb(migratorUrl(), { max: 1 });
  before = mkdtempSync(join(tmpdir(), 'jobs-0037-'));
  cpSync(migrations, before, { recursive: true });
  const journal = JSON.parse(readFileSync(join(before, 'meta', '_journal.json'), 'utf8')) as {
    entries: { tag: string }[];
  };
  journal.entries = journal.entries.filter((e) => e.tag < '0038');
  writeFileSync(join(before, 'meta', '_journal.json'), JSON.stringify(journal));
});

afterAll(async () => {
  await migrator?.$client.end();
  if (before) rmSync(before, { recursive: true, force: true });
  await container?.stop();
});

describe('Migration 0038 (AIV-P1-557)', () => {
  // SAFETY: mutation check: restored the RAISE EXCEPTION on a missing QA starter and a renamed competency -> this test failed (the migration aborted)
  it('goes on when a shipped competency is renamed and the QA starters are gone, and says so in the reason', async () => {
    await migrate(migrator, { migrationsFolder: before, migrationsSchema: 'migrations', migrationsTable: 'jobs' });
    // The freeze triggers guard published versions from the app; the test plays an operator who edited before they existed.
    for (const t of ['catalogue_pack_competency', 'catalogue_job_type'])
      await migrator.execute(sql.raw(`alter table jobs.${t} disable trigger user`));
    await migrator.execute(sql`update jobs.catalogue_pack_competency set name = 'Renamed by an operator'
      where pack_key = 'payments_fintech' and name = 'Idempotent payment APIs and retries'`);
    await migrator.execute(sql`update jobs.catalogue_job_type set state = 'archived' where key = 'qa_test_automation'`);
    for (const t of ['catalogue_pack_competency', 'catalogue_job_type'])
      await migrator.execute(sql.raw(`alter table jobs.${t} enable trigger user`));

    execFileSync(process.execPath, [dbCli, 'migrate'], {
      env: { ...process.env, DATABASE_MIGRATOR_URL: migratorUrl() },
      stdio: 'pipe',
    });

    const [row] = await migrator.execute<{ reason: string; version: number }>(
      // Version 3 is the one migration 0038 publishes; version 4 (migration 0040, AIV-P1-558) copies it.
      sql`select reason, version from jobs.catalogue_version where status = 'published' and version = 3`,
    );
    expect(row?.reason).toMatch(/\d+ entries still without levels 2 and 4/);
    expect(row?.reason).not.toContain('for every competency');
    const renamed = await migrator.execute<{ level_2: string | null }>(
      sql`select level_2 from jobs.catalogue_pack_competency where version = ${row?.version ?? 0} and name = 'Renamed by an operator'`,
    );
    expect(renamed).toHaveLength(1);
    expect(renamed[0]?.level_2).toBeNull();
  });
});
