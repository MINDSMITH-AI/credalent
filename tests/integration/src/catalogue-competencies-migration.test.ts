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

// AIV-P1-683: migration 0047 publishes the platform competencies and each job type's defaults as a new version. Entries
// are stored on the migrations up to 0046, then the full `db migrate` runs over them. Version 6 (0049, AIV-P1-720) adds the
// base catalogue on top, so what 0047 did is read from version 5. Synthetic catalogue text only.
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
const one = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) =>
  [...(await migrator.execute<T>(query))][0];

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  const admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await admin.$client.end();
  migrator = createDb(migratorUrl(), { max: 1 });
  before = mkdtempSync(join(tmpdir(), 'jobs-0046-'));
  cpSync(migrations, before, { recursive: true });
  const journal = JSON.parse(readFileSync(join(before, 'meta', '_journal.json'), 'utf8')) as {
    entries: { idx: number }[];
  };
  journal.entries = journal.entries.filter((e) => e.idx <= 46);
  writeFileSync(join(before, 'meta', '_journal.json'), JSON.stringify(journal));
  await migrate(migrator, { migrationsFolder: before, migrationsSchema: 'migrations', migrationsTable: 'jobs' });
});

afterAll(async () => {
  await migrator?.$client.end();
  if (before) rmSync(before, { recursive: true, force: true });
  await container?.stop();
});

describe('Migration 0047 (AIV-P1-683)', () => {
  // SAFETY: mutation check: removed the open-draft RAISE from 0047 -> this test failed (refused only by the one-draft index, without 0047's message)
  it('stops while a catalogue draft is open, and applies nothing', async () => {
    await migrator.execute(sql`insert into jobs.catalogue_version (version, status, created_by, created_at)
      values (5, 'draft', 'system:seed', now())`);
    // Refused by 0047's own check, not only by the one-draft index its new version would hit.
    expect(() => migrateAll()).toThrow(/publish or discard the open catalogue draft/);
    expect(
      await one<{ status: string; competencies: number; applied: number }>(sql`select
        (select status from jobs.catalogue_version where version = 5) as status,
        (select count(*)::int from jobs.catalogue_competency) as competencies,
        (select count(*)::int from migrations.jobs) as applied`),
    ).toEqual({ status: 'draft', competencies: 0, applied: 47 });
    await migrator.execute(sql`delete from jobs.catalogue_version where version = 5`);
  });

  // SAFETY: mutation check: read t.starter_competencies, not the de-duplicated array, in 0047's job type loop -> this test failed (a primary key violation)
  // SAFETY: mutation check: removed the UPDATE of starter_competencies from 0047 -> this test failed (the starters as typed)
  it("gives a job type an operator added its starters as defaults: each once, equal weights, the competencies' names", async () => {
    // Added in version 4 before 0047: an unknown starter twice (two spellings) and a known one in another case.
    await migrator.execute(sql`insert into jobs.catalogue_job_type (version, key, position, label, evidence,
      starter_competencies) values (4, 'security_engineering', 90, '{"en":"Security engineering"}'::jsonb,
      '{"en":"Threat models and security reviews"}'::jsonb,
      array['Threat modelling', 'threat  modelling', 'incident Response'])`);
    migrateAll();

    const version = await one<{ version: number; status: string }>(
      sql`select version, status from jobs.catalogue_version where version = 5`,
    );
    expect(version).toEqual({ version: 5, status: 'published' });
    const defaults = await migrator.execute<{ key: string; weight: number; level: number; type: string }>(
      sql`select competency_key as key, weight_percent as weight, level_needed as level, type
        from jobs.catalogue_job_type_competency where version = 5 and job_type_key = 'security_engineering'
        order by position`,
    );
    expect([...defaults]).toEqual([
      { key: 'threat_modelling', weight: 50, level: 3, type: 'mandatory' },
      { key: 'incident_response', weight: 50, level: 3, type: 'mandatory' },
    ]);
    // The unknown starter became a competency with generic level text; the known one is the seed's.
    expect(
      await one(sql`select name, level_1, level_3, level_5 from jobs.catalogue_competency
        where version = 5 and key = 'threat_modelling'`),
    ).toEqual({
      name: 'Threat modelling',
      level_1: 'Understands the basics and contributes with close guidance.',
      level_3: 'Works independently and meets the expected standard.',
      level_5: 'Shapes practice beyond the team and solves new problems.',
    });
    expect(
      await one<{ n: number }>(sql`select count(*)::int as n from jobs.catalogue_competency
        where version = 5 and lower(name) = 'incident response'`),
    ).toEqual({ n: 1 });
    expect(
      await one(sql`select starter_competencies as starters from jobs.catalogue_job_type
        where version = 5 and key = 'security_engineering'`),
    ).toEqual({ starters: ['Threat modelling', 'Incident response'] });
    // Version 4 keeps the starters as they were typed (ADR-013 point 4).
    expect(
      await one(sql`select starter_competencies as starters from jobs.catalogue_job_type
        where version = 4 and key = 'security_engineering'`),
    ).toEqual({ starters: ['Threat modelling', 'threat  modelling', 'incident Response'] });
  });
});
