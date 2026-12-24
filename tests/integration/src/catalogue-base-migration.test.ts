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
  // SAFETY: mutation check: removed "AND (SELECT count(DISTINCT c.key) = count(*) ..." from 0049's base_job_type -> this test failed (a job type with a missing competency: not-null violation, 23502)
  // SAFETY: mutation check: matched base_competency by name only (removed "c.key = x.k OR") -> this test failed (the reason lists four more job types left out)
  // SAFETY: mutation check: read c.state <> 'archived' instead of the offered states in base_competency -> this test failed (security_engineering no longer left out)
  it('uses what an operator already holds in place of the base entry, and leaves out a job type it cannot complete', async () => {
    // Version 5 as an operator left it before 0049. A published version is frozen, so the rename goes around the trigger.
    await migrator.execute(
      sql`alter table jobs.catalogue_competency disable trigger catalogue_competency_frozen_check`,
    );
    await migrator.execute(sql`update jobs.catalogue_competency set name = 'Code quality and automated testing'
      where version = 5 and key = 'code_quality_and_testing'`);
    await migrator.execute(
      sql`alter table jobs.catalogue_competency enable always trigger catalogue_competency_frozen_check`,
    );
    await migrator.execute(sql`insert into jobs.catalogue_skill (version, key, position, name, category, description,
        level_1, level_2, level_3, level_4, level_5)
      values (5, 'apache_kafka', 900, 'Kafka at our scale', 'tool', 'Our own wording.', 'a', 'b', 'c', 'd', 'e'),
        (5, 'our_grpc', 901, 'gRPC', 'technical', 'Our own wording.', 'a', 'b', 'c', 'd', 'e'),
        (5, 'our_valkey', 902, 'Valkey', 'tool', 'Our own wording.', 'a', 'b', 'c', 'd', 'e'),
        (5, 'our_power_bi', 903, 'Power-BI', 'tool', 'Our own wording.', 'a', 'b', 'c', 'd', 'e')`);
    await migrator.execute(sql`insert into jobs.catalogue_family (version, key, position, label, state)
      values (5, 'our_marketing', 90, '{"en":"Marketing"}'::jsonb, 'published')`);
    await migrator.execute(sql`insert into jobs.catalogue_competency (version, key, position, name, meaning, evidence,
        level_1, level_2, level_3, level_4, level_5, state)
      values (5, 'our_cloud', 900, 'cloud  Architecture', 'Ours.', 'Designs.', 'a', 'b', 'c', 'd', 'e', 'published'),
        (5, 'data_pipeline_engineering', 901, 'Our pipelines', 'Ours.', 'Runs.', 'a', 'b', 'c', 'd', 'e', 'published'),
        (5, 'our_threats', 902, 'Threat modelling and secure design', 'Ours.', 'Models.', 'a', 'b', 'c', 'd', 'e', 'draft')`);
    await migrator.execute(sql`insert into jobs.catalogue_job_type (version, key, position, label, evidence,
        starter_competencies)
      values (5, 'backend_engineering', 90, '{"en":"Our backend"}'::jsonb, '{"en":"Ours"}'::jsonb, array['Observability']),
        (5, 'ux_researcher', 91, '{"en":"UX research"}'::jsonb, '{"en":"Ours"}'::jsonb, array['Observability'])`);
    // Job types are hashed without `retired`: 0050 drops that column after this version was stored (AIV-P1-684).
    const hash = () =>
      one(sql`select (select md5(string_agg(t::text, ',' order by t::text)) from jobs.catalogue_skill_link t where version = 5) as links,
        (select md5(string_agg(j::text, ',' order by j::text)) from (select to_jsonb(t) - 'retired' as j
          from jobs.catalogue_job_type t where version = 5) x) as "jobTypes",
        (select md5(string_agg(t::text, ',' order by t::text)) from jobs.catalogue_competency t where version = 5) as competencies`);
    const versionFive = await hash();
    // As a long-lived database is: with statistics that know nothing of the version about to be written, so the planner
    // takes it for one row. A first draft of 0049 had a query that then ran for 8 minutes; the migrate job has 10.
    await migrator.execute(sql`analyze`);
    const started = Date.now();
    migrateAll();
    expect(Date.now() - started).toBeLessThan(60_000);

    // What was left out is in the reason the console's history shows: the two job types whose key or label is taken,
    // and the one whose competency is only a draft.
    const version = await one<{ version: number; status: string; by: string; reason: string }>(
      sql`select version, status, published_by as by, reason from jobs.catalogue_version order by version desc limit 1`,
    );
    expect(version).toMatchObject({ version: 6, status: 'published', by: 'system:seed' });
    expect(version?.reason).toContain('Job types left out: backend_engineering, security_engineering, ux_research.');
    // The operator's skill on a base key keeps its text, gains no base alias, and takes the base links.
    expect(
      await one(sql`select s.name,
          (select count(*)::int from jobs.catalogue_skill_alias a where a.version = 6 and a.skill_key = s.key) as aliases,
          (select count(*)::int from jobs.catalogue_skill_link l where l.version = 6 and l.skill_key = s.key) as links
        from jobs.catalogue_skill s where s.version = 6 and s.key = 'apache_kafka'`),
    ).toEqual({ name: 'Kafka at our scale', aliases: 0, links: 3 });
    // The operator's skill with a base name stands for it: no second gRPC, and the base links point at theirs.
    expect(
      await one(sql`select (select count(*)::int from jobs.catalogue_skill where version = 6 and key = 'grpc') as base,
        (select count(*)::int from jobs.catalogue_skill_link where version = 6 and skill_key = 'our_grpc') as links,
        (select count(*)::int from jobs.catalogue_skill_alias where version = 6 and normalised = 'valkey') as "valkeyAlias",
        (select count(*)::int from jobs.catalogue_skill where version = 6 and key = 'redis') as redis`),
    ).toEqual({ base: 0, links: 2, valkeyAlias: 0, redis: 1 });
    // A name that differs only in punctuation is the same skill, and the operator's family with a base label is used.
    expect(
      await one(sql`select (select count(*)::int from jobs.catalogue_skill where version = 6 and key = 'power_bi') as "powerBi",
        (select count(*)::int from jobs.catalogue_skill_link where version = 6 and skill_key = 'our_power_bi') as links,
        (select count(*)::int from jobs.catalogue_family where version = 6 and key = 'marketing') as "baseFamily",
        (select family from jobs.catalogue_job_type where version = 6 and key = 'growth_marketing') as family`),
    ).toEqual({ powerBi: 0, links: 2, baseFamily: 0, family: 'our_marketing' });
    // The operator's competency stands for the base one of the same name, or on the same key: job types and links use it.
    expect(
      await one(sql`select (select count(*)::int from jobs.catalogue_competency where version = 6 and key = 'cloud_architecture') as base,
        (select competency_key from jobs.catalogue_job_type_competency
          where version = 6 and job_type_key = 'solution_architecture' and weight_percent = 15) as "default",
        (select count(*)::int from jobs.catalogue_skill_link
          where version = 6 and competency = 'cloud  Architecture') as links,
        (select starter_competencies[1] from jobs.catalogue_job_type where version = 6 and key = 'data_engineering') as "onKey"`),
    ).toEqual({ base: 0, default: 'our_cloud', links: 10, onKey: 'Our pipelines' });
    // A renamed competency is found by its key: its job types are added and name it as it reads now.
    expect(
      await one(sql`select t.starter_competencies[2] as starter,
          (select count(*)::int from jobs.catalogue_skill_link l
            where l.version = 6 and l.competency = 'Code quality and automated testing' and l.skill_key = 'refactoring') as link
        from jobs.catalogue_job_type t where t.version = 6 and t.key = 'frontend_engineering'`),
    ).toEqual({ starter: 'Code quality and automated testing', link: 1 });
    // The operator's job types are untouched; the left-out ones are absent whole.
    expect(
      await one(sql`select (select label ->> 'en' from jobs.catalogue_job_type where version = 6 and key = 'backend_engineering') as label,
        (select count(*)::int from jobs.catalogue_job_type_competency where version = 6 and job_type_key = 'backend_engineering') as defaults,
        (select count(*)::int from jobs.catalogue_job_type where version = 6 and key in ('security_engineering', 'ux_research')) as "leftOut"`),
    ).toEqual({ label: 'Our backend', defaults: 0, leftOut: 0 });
    // Every job type the migration added has defaults totalling 100, named by its starters, on offered competencies.
    expect([
      ...(await migrator.execute(sql`select t.key from jobs.catalogue_job_type t where t.version = 6
        and not exists (select 1 from jobs.catalogue_job_type o where o.version = 5 and o.key = t.key)
        and ((select coalesce(sum(weight_percent), 0) from jobs.catalogue_job_type_competency d
              where d.version = 6 and d.job_type_key = t.key) <> 100
          or cardinality(t.starter_competencies) <> (select count(*) from jobs.catalogue_job_type_competency d
              where d.version = 6 and d.job_type_key = t.key)
          or exists (select 1 from jobs.catalogue_job_type_competency d join jobs.catalogue_competency c
              on c.version = 6 and c.key = d.competency_key
              where d.version = 6 and d.job_type_key = t.key and c.state not in ('published', 'deprecated')))`)),
    ]).toEqual([]);
    // Version 5 is as it was (ADR-013 point 4).
    expect(await hash()).toEqual(versionFive);
  });
});
