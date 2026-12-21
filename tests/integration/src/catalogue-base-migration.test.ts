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

// AIV-P1-720: migration 0049 publishes the base catalogue as a new version. Entries an operator holds are stored on the
// migrations up to 0048, then the full `db migrate` runs over them. Synthetic catalogue text only.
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
  before = mkdtempSync(join(tmpdir(), 'jobs-0048-'));
  cpSync(migrations, before, { recursive: true });
  const journal = JSON.parse(readFileSync(join(before, 'meta', '_journal.json'), 'utf8')) as {
    entries: { idx: number }[];
  };
  journal.entries = journal.entries.filter((e) => e.idx <= 48);
  writeFileSync(join(before, 'meta', '_journal.json'), JSON.stringify(journal));
  await migrate(migrator, { migrationsFolder: before, migrationsSchema: 'migrations', migrationsTable: 'jobs' });
});

afterAll(async () => {
  await migrator?.$client.end();
  if (before) rmSync(before, { recursive: true, force: true });
  await container?.stop();
});

describe('Migration 0049 (AIV-P1-720)', () => {
  // SAFETY: mutation check: removed the open-draft RAISE from 0049 -> this test failed (refused by the one-draft index, 23505)
  it('stops while a catalogue draft is open, and applies nothing', async () => {
    await migrator.execute(sql`insert into jobs.catalogue_version (version, status, created_by, created_at)
      values (6, 'draft', 'system:seed', now())`);
    // P0001 is 0049's own RAISE; the one-draft index its new version would hit is 23505 (the query text is echoed either way).
    expect(() => migrateAll()).toThrow(/Failed query \(P0001/);
    expect(
      await one(sql`select (select status from jobs.catalogue_version where version = 6) as status,
        (select count(*)::int from jobs.catalogue_job_type where version = 6) as "jobTypes",
        (select count(*)::int from migrations.jobs) as applied`),
    ).toEqual({ status: 'draft', jobTypes: 0, applied: 49 });
    await migrator.execute(sql`delete from jobs.catalogue_version where version = 6`);
  });

  // SAFETY: mutation check: removed "s.key = x.k OR" from 0049's skill insert -> this test failed (a primary key violation)
  // SAFETY: mutation check: removed the base_default NOT EXISTS from 0049's base_job_type -> this test failed (Security engineering published with weights totalling 75)
  it('keeps what an operator already holds, and leaves out a job type whose competency is not offered', async () => {
    // In version 5 before 0049: the operator's own Kafka skill, a competency with a base name under another key, a job
    // type on a base key, and a base competency name archived.
    await migrator.execute(sql`insert into jobs.catalogue_skill (version, key, position, name, category, description,
        level_1, level_2, level_3, level_4, level_5)
      values (5, 'apache_kafka', 900, 'Kafka at our scale', 'tool', 'Our own wording.', 'a', 'b', 'c', 'd', 'e')`);
    await migrator.execute(sql`insert into jobs.catalogue_competency (version, key, position, name, meaning, evidence,
        level_1, level_2, level_3, level_4, level_5, state)
      values (5, 'our_cloud', 900, 'cloud  Architecture', 'Ours.', 'Designs.', 'a', 'b', 'c', 'd', 'e', 'published'),
        (5, 'our_threats', 901, 'Threat modelling and secure design', 'Ours.', 'Models.', 'a', 'b', 'c', 'd', 'e', 'archived')`);
    await migrator.execute(sql`insert into jobs.catalogue_job_type (version, key, position, label, evidence,
        starter_competencies)
      values (5, 'backend_engineering', 90, '{"en":"Our backend"}'::jsonb, '{"en":"Ours"}'::jsonb, array['Observability'])`);
    migrateAll();

    expect(
      await one(
        sql`select version, status, published_by as by from jobs.catalogue_version order by version desc limit 1`,
      ),
    ).toEqual({ version: 6, status: 'published', by: 'system:seed' });
    // The operator's skill keeps its text and gains no base alias or link.
    expect(
      await one(sql`select s.name,
          (select count(*)::int from jobs.catalogue_skill_alias a where a.version = 6 and a.skill_key = s.key) as aliases,
          (select count(*)::int from jobs.catalogue_skill_link l where l.version = 6 and l.skill_key = s.key) as links
        from jobs.catalogue_skill s where s.version = 6 and s.key = 'apache_kafka'`),
    ).toEqual({ name: 'Kafka at our scale', aliases: 0, links: 0 });
    // The operator's competency stands in for the base one of the same name: job types and links use it.
    expect(
      await one(sql`select (select count(*)::int from jobs.catalogue_competency where version = 6 and key = 'cloud_architecture') as base,
        (select competency_key from jobs.catalogue_job_type_competency
          where version = 6 and job_type_key = 'solution_architecture' and weight_percent = 15) as "default",
        (select count(*)::int from jobs.catalogue_skill_link
          where version = 6 and competency = 'cloud  Architecture') as links`),
    ).toEqual({ base: 0, default: 'our_cloud', links: 10 });
    // The operator's job type on a base key is untouched; the one whose competency is archived is left out whole.
    expect(
      await one(sql`select (select label ->> 'en' from jobs.catalogue_job_type where version = 6 and key = 'backend_engineering') as label,
        (select count(*)::int from jobs.catalogue_job_type_competency where version = 6 and job_type_key = 'backend_engineering') as defaults,
        (select count(*)::int from jobs.catalogue_job_type where version = 6 and key = 'security_engineering') as security`),
    ).toEqual({ label: 'Our backend', defaults: 0, security: 0 });
    // Every job type the migration added has defaults totalling 100, named by its starters.
    expect([
      ...(await migrator.execute(sql`select t.key from jobs.catalogue_job_type t where t.version = 6
        and t.key not in ('backend_engineering') and not exists (select 1 from jobs.catalogue_job_type o where o.version = 5 and o.key = t.key)
        and ((select coalesce(sum(weight_percent), 0) from jobs.catalogue_job_type_competency d
              where d.version = 6 and d.job_type_key = t.key) <> 100
          or cardinality(t.starter_competencies) <> (select count(*) from jobs.catalogue_job_type_competency d
              where d.version = 6 and d.job_type_key = t.key))`)),
    ]).toEqual([]);
    // Version 5 is as it was (ADR-013 point 4).
    expect(
      await one(sql`select (select count(*)::int from jobs.catalogue_job_type where version = 5) as "jobTypes",
        (select count(*)::int from jobs.catalogue_skill where version = 5) as skills`),
    ).toEqual({ jobTypes: 11, skills: 129 });
  });
});
