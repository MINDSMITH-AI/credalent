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

// AIV-P1-556: migration 0036 makes job types roles in families. Every version, published ones too, gets the families and
// each job type it knows its family, keeping its key, so pinned rubrics still resolve; a job type an operator added on an
// environment stays unplaced; and published versions stay frozen afterwards (ADR-013 point 4). Entries are stored on the
// migrations up to 0035, then the full `db migrate` runs over them. Synthetic catalogue text only.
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
  before = mkdtempSync(join(tmpdir(), 'jobs-0035-'));
  cpSync(migrations, before, { recursive: true });
  const journal = JSON.parse(readFileSync(join(before, 'meta', '_journal.json'), 'utf8')) as {
    entries: { idx: number }[];
  };
  journal.entries = journal.entries.filter((e) => e.idx <= 35);
  writeFileSync(join(before, 'meta', '_journal.json'), JSON.stringify(journal));
});

afterAll(async () => {
  await migrator?.$client.end();
  if (before) rmSync(before, { recursive: true, force: true });
  await container?.stop();
});

describe('Migration 0036 (AIV-P1-556)', () => {
  // SAFETY: mutation check: removed the `UPDATE "jobs"."catalogue_job_type" t SET "family"` statement from 0036 -> this test failed (every job type read a null family)
  it('places each known job type in its family, in every version, and keeps the catalogue frozen', async () => {
    await migrate(migrator, { migrationsFolder: before, migrationsSchema: 'migrations', migrationsTable: 'jobs' });
    // A leadership job type the seed publishes, and one an operator could have added on an environment.
    for (const key of ['engineering_management', 'custom_role'])
      await migrator.execute(sql`insert into jobs.catalogue_job_type (version, key, position, label, evidence,
        starter_competencies) values (1, ${key}, 90, ${JSON.stringify({ en: key })}::jsonb,
        '{"en":"Synthetic evidence"}'::jsonb, array['a','b','c','d'])`);

    execFileSync(process.execPath, [dbCli, 'migrate'], {
      env: { ...process.env, DATABASE_MIGRATOR_URL: migratorUrl() },
      stdio: 'pipe',
    });

    const families = await migrator.execute<{ key: string; label: string }>(
      sql`select key, label->>'en' as label from jobs.catalogue_family where version = 1 order by position`,
    );
    expect([...families].map((f) => f.label)).toEqual([
      'Software engineering',
      'AI and LLM engineering',
      'Data and machine learning',
      'Product',
      'Sales',
      'Technical writing and support',
    ]);
    const family = async (key: string) =>
      [
        ...(await migrator.execute<{ family: string | null }>(
          sql`select family from jobs.catalogue_job_type where version = 1 and key = ${key}`,
        )),
      ][0]?.family;
    expect(await family('ai_llm_engineering')).toBe('ai_llm');
    expect(await family('qa_test_automation')).toBe('engineering');
    expect(await family('engineering_management')).toBe('engineering');
    expect(await family('custom_role')).toBeNull();
    // Keys are kept: the version still holds every job type it held, under the same key.
    const [{ count } = { count: 0 }] = await migrator.execute<{ count: number }>(
      sql`select count(*)::int as count from jobs.catalogue_job_type where version = 1`,
    );
    expect(count).toBe(12);
    await expect(
      migrator.execute(sql`update jobs.catalogue_job_type set family = null where version = 1 and key = 'sales'`),
    ).rejects.toThrow();
    await expect(
      migrator.execute(sql`update jobs.catalogue_family set label = '{"en":"Changed"}' where version = 1`),
    ).rejects.toThrow();
    await expect(migrator.execute(sql`delete from jobs.catalogue_family where version = 1`)).rejects.toThrow();
  });
});
