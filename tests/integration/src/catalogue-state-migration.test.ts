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

// AIV-P1-555: migration 0035 turns the catalogue's `retired` flag into the lifecycle `state`: a retired entry becomes
// archived, everything else published, and a published version stays frozen afterwards (ADR-013 point 4);
// 0050 (AIV-P1-684) then drops the flag. Entries are
// stored on the migrations up to 0034, then the full `db migrate` runs over them. Synthetic catalogue text only.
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
  before = mkdtempSync(join(tmpdir(), 'jobs-0034-'));
  cpSync(migrations, before, { recursive: true });
  const journal = JSON.parse(readFileSync(join(before, 'meta', '_journal.json'), 'utf8')) as {
    entries: { idx: number }[];
  };
  journal.entries = journal.entries.filter((e) => e.idx <= 34);
  writeFileSync(join(before, 'meta', '_journal.json'), JSON.stringify(journal));
});

afterAll(async () => {
  await migrator?.$client.end();
  if (before) rmSync(before, { recursive: true, force: true });
  await container?.stop();
});

describe('Migrations 0035 (AIV-P1-555) and 0050 (AIV-P1-684)', () => {
  // SAFETY: mutation check: removed the `UPDATE ... SET "state" = 'archived' WHERE "retired"` statements from 0035 -> this test failed (the retired job type and pack read as published)
  it('moves retired entries to archived and keeps the frozen-row trigger on', async () => {
    await migrate(migrator, { migrationsFolder: before, migrationsSchema: 'migrations', migrationsTable: 'jobs' });
    // Inserts into a published version are allowed; only UPDATE and DELETE are frozen.
    await migrator.execute(sql`insert into jobs.catalogue_job_type (version, key, position, label, evidence,
      starter_competencies, retired) values (1, 'retired_kind', 90, '{"en":"Retired kind"}'::jsonb,
      '{"en":"Synthetic evidence"}'::jsonb, array['a','b','c','d'], true)`);
    await migrator.execute(sql`insert into jobs.catalogue_pack (version, key, position, label, retired)
      values (1, 'retired_kit', 90, '{"en":"Retired kit"}'::jsonb, true)`);

    execFileSync(process.execPath, [dbCli, 'migrate'], {
      env: { ...process.env, DATABASE_MIGRATOR_URL: migratorUrl() },
      stdio: 'pipe',
    });

    const states = (table: string, key: string) =>
      migrator.execute<{ state: string }>(sql`select state from ${sql.identifier('jobs')}.${sql.identifier(table)}
        where version = 1 and key = ${key}`);
    expect([...(await states('catalogue_job_type', 'retired_kind'))]).toEqual([{ state: 'archived' }]);
    expect([...(await states('catalogue_job_type', 'sales'))]).toEqual([{ state: 'published' }]);
    expect([...(await states('catalogue_pack', 'retired_kit'))]).toEqual([{ state: 'archived' }]);
    expect([...(await states('catalogue_pack', 'healthcare'))]).toEqual([{ state: 'published' }]);
    // SAFETY: mutation check: added `DROP TRIGGER "catalogue_pack_frozen_check"` to 0050 -> this test failed (the update resolved)
    await expect(
      migrator.execute(
        sql`update jobs.catalogue_pack set state = 'published' where version = 1 and key = 'retired_kit'`,
      ),
    ).rejects.toThrow();

    // 0050 drops the flag from all five tables once no release selects it (AIV-P1-684).
    const withRetired = await migrator.execute<{
      table_name: string;
    }>(sql`select table_name from information_schema.columns
      where table_schema = 'jobs' and table_name like 'catalogue\\_%' and column_name = 'retired'`);
    expect([...withRetired]).toHaveLength(0);
  });
});
