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

// AIV-P1-691: migration 0051 on a database an operator has used: stored on the migrations up to 0050, then the full
// `db migrate` runs over it. Synthetic catalogue text only.
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const repoRoot = join(import.meta.dirname, '..', '..', '..');
const migrations = join(repoRoot, 'modules', 'jobs', 'src', 'infrastructure', 'migrations');
const dbCli = join(repoRoot, 'packages', 'db', 'src', 'cli.ts');

let container: StartedPostgreSqlContainer;
let migrator: Db;
let before: string;

const migratorUrl = () =>
  `postgres://aivera_migrator:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const migrateAll = () =>
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: migratorUrl() },
    stdio: 'pipe',
  });
const state = async () =>
  [
    ...(await migrator.execute(sql`select max(version)::int as version,
      (select count(*)::int from jobs.catalogue_job_type where key = 'other_role') as fallbacks
      from jobs.catalogue_version`)),
  ][0];

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  const admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await admin.$client.end();
  migrator = createDb(migratorUrl(), { max: 1 });
  before = mkdtempSync(join(tmpdir(), 'jobs-0050-'));
  cpSync(migrations, before, { recursive: true });
  const journal = JSON.parse(readFileSync(join(before, 'meta', '_journal.json'), 'utf8')) as {
    entries: { idx: number }[];
  };
  journal.entries = journal.entries.filter((e) => e.idx <= 50);
  writeFileSync(join(before, 'meta', '_journal.json'), JSON.stringify(journal));
  await migrate(migrator, { migrationsFolder: before, migrationsSchema: 'migrations', migrationsTable: 'jobs' });
});

afterAll(async () => {
  await migrator?.$client.end();
  if (before) rmSync(before, { recursive: true, force: true });
  await container?.stop();
});

describe('Migration 0051 (AIV-P1-691)', () => {
  // SAFETY: mutation check: removed the open-draft RAISE from 0051 -> this test failed (the one-draft index, not P0001)
  it('stops while a catalogue draft is open, and applies nothing', async () => {
    await migrator.execute(sql`insert into jobs.catalogue_version (version, status, created_by, created_at)
      values (7, 'draft', 'system:seed', now())`);
    expect(() => migrateAll()).toThrow(/Failed query \(P0001/);
    expect(await state()).toEqual({ version: 7, fallbacks: 0 });
    await migrator.execute(sql`delete from jobs.catalogue_version where version = 7`);
  });

  // SAFETY: mutation check: removed the key-or-label check's RETURN from 0051 -> this test failed (version 8)
  it("publishes nothing over an operator's own job type with that name", async () => {
    await migrator.execute(sql`insert into jobs.catalogue_version (version, status, created_by, created_at)
      values (7, 'draft', 'system:seed', now())`);
    await migrator.execute(sql`insert into jobs.catalogue_job_type (version, key, position, label, evidence,
      starter_competencies) values (7, 'night_work', 0, '{"en":"Other role"}', '{"en":"Work samples"}', array['Nights'])`);
    await migrator.execute(sql`update jobs.catalogue_version set status = 'published',
      published_by = 'system:seed', published_at = now(), reason = 'Synthetic operator entry' where version = 7`);
    migrateAll();
    expect(await state()).toEqual({ version: 7, fallbacks: 0 });
  });
});
