import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import { JobError, type Competency, type JobsContract } from '@credalent/jobs';
import { createCatalogueReads, createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-043: the catalogue tables and published version 1 (ADR-013), on real PostgreSQL. AIV-P2-044: readers take the
// latest published version, and the jobs module validates keys against it.

const repo = join(import.meta.dirname, '..', '..', '..');
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(repo, 'packages', 'db', 'src', 'cli.ts');
const seedSql = readFileSync(
  join(repo, 'modules', 'jobs', 'src', 'infrastructure', 'migrations', '0017_catalogue_v1_seed.sql'),
  'utf8',
);
// The base catalogue that version 7 is generated from (AIV-P1-720).
const base = JSON.parse(readFileSync(join(repo, 'tools', 'seed', 'src', 'catalogue-base.json'), 'utf8')) as {
  jobTypes: { key: string }[];
};
// The snapshot generated from the code catalogue before AIV-P2-044 deleted it; the seed migration is written from it.
const snapshot: unknown = JSON.parse(
  readFileSync(join(repo, 'modules', 'jobs', 'src', 'infrastructure', 'catalogue-v1.json'), 'utf8'),
);

const TABLES = [
  'catalogue_version',
  'catalogue_family',
  'catalogue_job_type',
  'catalogue_region',
  'catalogue_pack',
  'catalogue_pack_competency',
  'catalogue_regional_hint',
  'catalogue_skill',
  'catalogue_skill_alias',
  'catalogue_skill_link',
  'catalogue_competency',
  'catalogue_job_type_competency',
];

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let migrator: Db;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const migrate = () =>
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });

const pgError = (promise: Promise<unknown>) =>
  promise.then(
    () => ({ code: 'none', constraint: undefined }),
    (error: { code?: string; constraint?: string; cause?: unknown }) => {
      const pg = (error.cause ?? error) as { code?: string; constraint_name?: string };
      return { code: error.code ?? pg.code, constraint: error.constraint ?? pg.constraint_name };
    },
  );

const counts = async () =>
  Object.fromEntries(
    await Promise.all(
      TABLES.map(async (t) => {
        const [row] = await admin.execute<{ n: number }>(
          sql`select count(*)::int as n from ${sql.identifier('jobs')}.${sql.identifier(t)}`,
        );
        return [t, row?.n];
      }),
    ),
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  migrate();
  app = createDb(urlFor('aivera_app'), { max: 1 });
  migrator = createDb(urlFor('aivera_migrator'), { max: 1 });
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), migrator?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

// Version 3 adds levels 2 and 4 to an entry of version 1.
const fiveLevels = <E extends { levels: object }>(entry: E) => ({
  ...entry,
  levels: { ...entry.levels, 2: expect.any(String), 4: expect.any(String) },
});

describe('Feature: Catalogue tables seeded with version 1', () => {
  // The drift test (AIV-P2-044): the snapshot the AI evals and unit tests read is what the database publishes.
  // SAFETY: mutation check: renamed one competency in catalogue-v1.json -> this test failed
  // AIV-P1-190: version 2 (migration 0029) is version 1 with the code anchors of "Test automation design" added.
  // AIV-P1-557: version 3 (migration 0038) adds level 2 and 4 descriptions to every competency and hint, and the anchors
  // of the other three QA starters. AIV-P1-683: version 5 (migration 0047) adds the platform competencies, each job
  // type's defaults and more skills. Version 7 (0049, AIV-P1-720) adds the base catalogue.
  it('Scenario: Version 1 equals the committed snapshot of the code catalogue; later versions add only anchors, levels, skills and competencies', async () => {
    const catalogue = await createCatalogueReads(app).getPublishedCatalogue();
    const v1 = snapshot as {
      jobTypes: { key: string }[];
      families: object[];
      packs: { competencies: { levels: object }[]; hints: { levels: object }[] }[];
    };
    const levels = { 1: expect.any(Array), 3: expect.any(Array), 5: expect.any(Array) };
    expect(catalogue).toEqual({
      ...v1,
      version: 7,
      // AIV-P1-720: version 7 adds two families and 24 job types after the existing ones.
      families: [
        ...v1.families,
        { key: 'marketing', label: { en: 'Marketing' }, state: 'published' },
        { key: 'operations', label: { en: 'People and finance' }, state: 'published' },
      ],
      // AIV-P1-558: version 4 (migration 0040) adds the first skills catalogue.
      skills: expect.any(Array),
      // AIV-P1-683: version 5 (migration 0047) adds the platform competencies and each job type's defaults; the
      // starters stay as version 1 has them (catalogue-competencies.test.ts checks the defaults name them).
      competencies: expect.any(Array),
      jobTypes: [
        ...v1.jobTypes.map((t) =>
          t.key === 'qa_test_automation'
            ? {
                ...t,
                defaults: expect.any(Array),
                codeAnchors: {
                  'Test automation design': levels,
                  'Defect finding and reporting': levels,
                  'CI and release quality': levels,
                  'Test strategy and risk': levels,
                },
              }
            : { ...t, defaults: expect.any(Array) },
        ),
        ...base.jobTypes.map(({ key }) => expect.objectContaining({ key, state: 'published' })),
        // AIV-P1-691: version 7 adds the fallback after them.
        expect.objectContaining({ key: 'other_role', state: 'published' }),
      ],
      packs: v1.packs.map((p) => ({
        ...p,
        competencies: p.competencies.map(fiveLevels),
        hints: p.hints.map(fiveLevels),
      })),
      status: 'published',
      publishedAt: expect.any(Date),
      publishedBy: 'system:seed',
      reason: expect.stringContaining('Other role'),
    });
    expect(catalogue.skills).toHaveLength(430);
    expect(catalogue.competencies).toHaveLength(135);
    const [fifth] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from jobs.catalogue_competency where version = 5`,
    );
    expect(fifth?.n).toBe(52);
    expect(catalogue.jobTypes.every((t) => t.defaults.length === t.starterCompetencies.length)).toBe(true);
    // Versions 1 to 4 are unchanged: no platform competency or default in them.
    const [before] = await admin.execute<{ n: number }>(sql`select (select count(*) from jobs.catalogue_competency
      where version <= 4) + (select count(*) from jobs.catalogue_job_type_competency where version <= 4) as n`);
    expect(Number(before?.n)).toBe(0);
    // Versions 1 and 2 are unchanged: no level 2 or 4 in them (a published version never changes, ADR-013 point 4).
    const [early] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from jobs.catalogue_pack_competency where version <= 2 and (level_2 is not null or level_4 is not null)`,
    );
    expect(early?.n).toBe(0);
    const qa = catalogue.jobTypes.find((t) => t.key === 'qa_test_automation');
    expect(qa?.codeAnchors['Test automation design']?.[1]).toEqual([
      'Tests only check that a page loads or a call returns',
      'fixed sleeps instead of waits on a condition',
      "tests depend on each other's order or shared state",
    ]);
    // Version 1 is unchanged: still published, with its own reason.
    const [first] = await admin.execute<{ reason: string }>(
      sql`select reason from jobs.catalogue_version where version = 1 and status = 'published'`,
    );
    expect(first?.reason).toBe('Catalogue version 1 from the code catalogue');
    // The snapshot really reaches every entry, so an empty catalogue on both sides cannot pass.
    expect(catalogue.jobTypes).toHaveLength(35);
    expect(catalogue.packs).toHaveLength(8);
    expect(catalogue.packs.every((p) => p.competencies.length > 0 && p.hints.length > 0)).toBe(true);
  });

  // AIV-P1-720: what the base catalogue promises, on the fully migrated database.
  it('Scenario: Version 7 gives every job type weighted competencies with skills, and no skill name means two skills', async () => {
    const [published] = await admin.execute<{ version: number }>(
      sql`select max(version)::int as version from jobs.catalogue_version where status = 'published'`,
    );
    expect(published?.version).toBe(7);
    const [n] = await admin.execute<{ job_types: number; competencies: number }>(sql`select
      (select count(*)::int from jobs.catalogue_job_type where version = 7) as job_types,
      (select count(*)::int from jobs.catalogue_competency where version = 7) as competencies`);
    expect(n).toEqual({ job_types: 35, competencies: 135 });
    const badWeights = await admin.execute(sql`select j.key, sum(d.weight_percent)::int as total
      from jobs.catalogue_job_type j
      left join jobs.catalogue_job_type_competency d on d.version = j.version and d.job_type_key = j.key
      where j.version = 7 group by j.key having sum(d.weight_percent) is distinct from 100`);
    expect([...badWeights]).toEqual([]);
    // A link names its competency by the lower-cased, space-collapsed name.
    const thin = await admin.execute(sql`select c.key, count(distinct l.skill_key)::int as skills
      from jobs.catalogue_competency c
      left join jobs.catalogue_skill_link l on l.version = c.version
        and l.competency_key = lower(regexp_replace(btrim(c.name), '\\s+', ' ', 'g'))
      where c.version = 7 and c.state = 'published' and exists (
        select 1 from jobs.catalogue_job_type_competency d
        join jobs.catalogue_job_type j on j.version = d.version and j.key = d.job_type_key and j.state = 'published'
        where d.version = c.version and d.competency_key = c.key)
        -- AIV-P1-691: the fallback's competency names no kind of work, so no skill is its own; skills come from the description.
        and c.key <> 'delivering_the_work_of_the_role'
      group by c.key having count(distinct l.skill_key) < 5 order by c.key`);
    expect([...thin]).toEqual([]);
    const ambiguous = await admin.execute(sql`select name, array_agg(distinct skill_key order by skill_key) as skills
      from (
        select normalised as name, skill_key from jobs.catalogue_skill_alias where version = 7
        union all
        select lower(regexp_replace(btrim(name), '\\s+', ' ', 'g')), key from jobs.catalogue_skill where version = 7
      ) as names
      group by name having count(distinct skill_key) > 1 order by name`);
    expect([...ambiguous]).toEqual([]);
    const kafka = await admin.execute(sql`select l.skill_key from jobs.catalogue_job_type_competency d
      join jobs.catalogue_competency c on c.version = d.version and c.key = d.competency_key
      join jobs.catalogue_skill_link l on l.version = c.version
        and l.competency_key = lower(regexp_replace(btrim(c.name), '\\s+', ' ', 'g'))
      where d.version = 7 and d.job_type_key = 'solution_architecture'
        and d.competency_key = 'event_driven_and_distributed_systems' and l.skill_key = 'apache_kafka'`);
    expect([...kafka]).toEqual([{ skill_key: 'apache_kafka' }]);
  });

  it('version 1 has at most 4 core competencies per job type per pack (the rule the editor enforces)', async () => {
    const over = await admin.execute(sql`select pack_key, job_type, count(*) from jobs.catalogue_pack_competency,
        unnest(core) as job_type where version = 1 group by pack_key, job_type having count(*) > 4`);
    expect([...over]).toEqual([]);
  });

  it('Scenario: The seed is idempotent', async () => {
    const before = await counts();
    expect(before['catalogue_version']).toBe(7);
    migrate();
    // The migrator's journal skips an applied migration, so the seed's own SQL is run again as well.
    await migrator.$client.unsafe(seedSql);
    expect(await counts()).toEqual(before);
  });

  describe('Scenario: Published rows are immutable', () => {
    // SAFETY: mutation check: dropped trigger catalogue_pack_competency_frozen_check in 0011 -> this test failed (row updated)
    // SAFETY: mutation check: function body without the EXISTS check (always RETURN) -> this test and the TRUNCATE test failed
    for (const role of ['aivera_app', 'aivera_migrator'] as const)
      it(`${role} cannot update or delete a row of the newest published version in any catalogue table`, async () => {
        const db = role === 'aivera_app' ? app : migrator;
        // The newest published version: the skill tables (AIV-P1-558) hold nothing in version 1.
        const [{ latest } = { latest: 1 }] = await admin.execute<{ latest: number }>(
          sql`select max(version)::int as latest from jobs.catalogue_version where status = 'published'`,
        );
        for (const t of TABLES) {
          const table = sql`${sql.identifier('jobs')}.${sql.identifier(t)}`;
          // A column each table has: the alias and link tables (AIV-P1-558) carry no state.
          const column = sql.identifier(
            {
              catalogue_version: 'reason',
              catalogue_skill_alias: 'alias',
              catalogue_skill_link: 'role',
              catalogue_job_type_competency: 'type',
            }[t] ?? 'state',
          );
          const refused = { code: '23514', constraint: 'catalogue_version_frozen_check' };
          expect(
            await pgError(db.execute(sql`update ${table} set ${column} = ${column} where version = ${latest}`)),
            t,
          ).toEqual(refused);
          expect(await pgError(db.execute(sql`delete from ${table} where version = ${latest}`)), t).toEqual(refused);
        }
      });

    // SAFETY: mutation check: catalogue_pack_frozen_check set to ENABLE, not ENABLE ALWAYS, in 0011 -> this test failed (O, not A)
    it('every freeze trigger is ENABLE ALWAYS, so session_replication_role = replica does not switch it off', async () => {
      const triggers = await admin.execute<{ name: string; enabled: string }>(sql`select tgname as name,
          tgenabled as enabled from pg_trigger where tgrelid::regclass::text like 'jobs.catalogue\_%' and not tgisinternal
          order by tgname`);
      // Two per table: six since 0016, catalogue_family since 0036 (AIV-P1-556), the three skill tables since 0039
      // (AIV-P1-558), the competency tables since 0046 (AIV-P1-683).
      expect([...triggers]).toHaveLength(24);
      expect([...triggers].filter((t) => t.enabled !== 'A')).toEqual([]);
    });

    it('the owner cannot empty a catalogue table with TRUNCATE, which skips row triggers', async () => {
      for (const t of TABLES)
        expect(
          await pgError(migrator.execute(sql`truncate ${sql.identifier('jobs')}.${sql.identifier(t)} cascade`)),
          t,
        ).toEqual({ code: '23514', constraint: 'catalogue_version_frozen_check' });
      expect((await counts())['catalogue_pack_competency']).toBeGreaterThan(0);
    });
  });

  it('Scenario: Only one draft at a time; a draft, unlike a published version, can be discarded', async () => {
    const draft = (version: number) =>
      app.execute(sql`insert into jobs.catalogue_version (version, status, created_by, created_at)
        values (${version}, 'draft', '0190d4a2-0000-7000-8000-00000000a1e1', now())`);
    await draft(8);
    expect(await pgError(draft(9))).toEqual({ code: '23505', constraint: 'catalogue_version_one_draft_idx' });
    await app.execute(sql`delete from jobs.catalogue_version where version = 8`);
    expect((await counts())['catalogue_version']).toBe(7);
  });

  // SAFETY: mutation check: hasEnglish without its coalesce in 0010 -> this test failed ({} and {"ar"} accepted)
  it('a label needs English text: no en, a non-string en or a blank en is refused', async () => {
    await app.execute(sql`insert into jobs.catalogue_version (version, status, created_by, created_at)
      values (8, 'draft', 'system:seed', now())`);
    try {
      for (const label of ['{}', '{"ar":"x"}', '{"en":5}', '{"en":" "}', '"UAE"'])
        expect(
          await pgError(
            app.execute(sql`insert into jobs.catalogue_region (version, key, position, label)
              values (8, 'gcc', 0, ${label}::jsonb)`),
          ),
          label,
        ).toEqual({ code: '23514', constraint: 'catalogue_region_label_check' });
    } finally {
      // A label wrongly accepted would block the draft's delete, so it goes first.
      await app.execute(sql`delete from jobs.catalogue_region where version = 8`);
      await app.execute(sql`delete from jobs.catalogue_version where version = 8`);
    }
  });

  it('a version actor is an opaque user id or system:seed, never a name or an email', async () => {
    expect(
      await pgError(
        app.execute(sql`insert into jobs.catalogue_version (version, status, created_by, created_at)
          values (4, 'draft', 'priya@example.com', now())`),
      ),
    ).toEqual({ code: '23514', constraint: 'catalogue_version_actor_check' });
  });
});

/** Thrown to roll back a probe transaction, so no probe row is left behind. */
class Rollback extends Error {}

const WS = '0190d4a2-0000-7000-8000-000000004301';
const USER = '0190d4a2-0000-7000-8000-00000000a1e1';
/** Writes one row as the superuser (no RLS, so no workspace is needed) and rolls it back; the write's outcome. */
const write = (rows: (key: string) => ReturnType<typeof sql>[], key: string) =>
  admin
    .transaction(async (tx) => {
      for (const row of rows(key)) await tx.execute(row);
      // Deferred constraint triggers (competency weights) run here, before the rollback.
      await tx.execute(sql`set constraints all immediate`);
      throw new Rollback();
    })
    .then(
      () => 'accepted',
      (error: unknown) => {
        if (error instanceof Rollback) return 'accepted';
        // Only a check constraint counts as refused: any other failure is a broken probe, not a passing example.
        const pg = ((error as { cause?: unknown }).cause ?? error) as { code?: string };
        if (pg.code === '23514') return 'refused';
        throw error;
      },
    );

const job = (jobType: string) =>
  sql`insert into jobs.job (id, workspace_id, title, job_type, description, stage, published, synthetic, created_by,
      created_at) values ('0190d4a2-0000-7000-8000-000000004302', ${WS}, 'Backend Engineer', ${jobType}, 'Synthetic.',
      'defining_rubric', false, true, ${USER}, now())`;
const competency = (packKey: string) => [
  job('software_engineering'),
  sql`insert into jobs.rubric_version (id, workspace_id, job_id, version, status, success_statement, created_by,
      created_at) values ('0190d4a2-0000-7000-8000-000000004303', ${WS}, '0190d4a2-0000-7000-8000-000000004302', 1,
      'draft', 'Ships reliable work.', ${USER}, now())`,
  sql`insert into jobs.competency (id, workspace_id, rubric_version_id, name, evidence_expected, weight_percent,
      level_needed, type, origin, pack_key, pack_version, position) values (gen_random_uuid(), ${WS},
      '0190d4a2-0000-7000-8000-000000004303', 'Ledger', 'Code', 100, 3, 'desirable', 'domain_pack', ${packKey}, 1, 0)`,
];
const account = (workType: string) => [
  sql`insert into candidate_accounts.account (identity_user_id, work_type, created_at, updated_at)
      values (${USER}, ${workType}, now(), now())`,
];

describe('Scenario Outline: Keys are validated by format, not by a hard-coded list', () => {
  // SAFETY: mutation check: competency_pack_format_check without the regex (only the reserved list) in 0010 -> this test failed (Payments-Fintech accepted)
  const examples = [
    ['payments_fintech', 'accepted'],
    ['insurance', 'accepted'],
    ['Payments-Fintech', 'refused'],
    ['x', 'refused'],
    ['none', 'refused'],
  ] as const;
  for (const [key, result] of examples)
    it(`a key "${key}" is ${result} as a competency pack_key, a job's job_type and a candidate's work_type`, async () => {
      expect({
        competency: await write(competency, key),
        job: await write((k) => [job(k)], key),
        workType: await write(account, key),
      }).toEqual({ competency: result, job: result, workType: result });
    });
});

/** "created", or the JobError message a create was refused with. */
const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => 'created',
    (error: unknown) => (error instanceof JobError ? `refused: ${error.message}` : Promise.reject(error)),
  );

// AIV-P2-044 Gherkin, through the jobs contract as the app calls it. Last in the file: the final scenario publishes
// version 8, which can never be removed.
describe('Feature: Read the published catalogue from the database', () => {
  const NOW = new Date('2026-11-20T09:00:00.000Z');
  const RIYA = '0190d4a2-0000-7000-8000-00000000a1e2';
  let jobs: JobsContract;
  let workspaces: WorkspacesContract;
  let ws: string;
  const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => workspaces.withWorkspace({ userId: RIYA }, ws, fn);
  const ledger: Competency = {
    name: 'Ledger and double-entry accounting',
    evidenceExpected: 'Ledger code with balancing tests',
    weightPercent: 100,
    levelNeeded: 3,
    type: 'desirable',
    origin: 'domain_pack',
    packKey: 'payments_fintech',
    packVersion: 2,
  };
  const create = (jobType: string, competencies: Competency[] = [ledger]) =>
    as((ctx) =>
      jobs.createJobWithDraftRubric(ctx, {
        title: 'Backend Engineer, Payments',
        jobType,
        description: 'Synthetic.',
        synthetic: true,
        competencies,
      }),
    );
  beforeAll(async () => {
    const audit = createAudit(app, () => NOW);
    workspaces = createWorkspaces(app, audit);
    jobs = createJobs(workspaces, audit, () => NOW);
    ws = (
      await workspaces.createWorkspace({
        name: 'Demo',
        company: 'Demo',
        hiringFocus: 'software_engineering',
        synthetic: true,
        creatorUserId: RIYA,
      })
    ).id;
  });

  it('Scenario: Only the published version is read outside /ops', async () => {
    await admin.execute(sql`insert into jobs.catalogue_version (version, status, created_by, created_at)
      values (8, 'draft', ${RIYA}, now())`);
    await admin.execute(sql`insert into jobs.catalogue_pack (version, key, position, label)
      values (8, 'insurance', 8, '{"en":"Insurance"}'::jsonb)`);
    try {
      const published = await createCatalogueReads(app).getPublishedCatalogue();
      expect(published.version).toBe(7);
      expect(published.packs.map((p) => p.key)).not.toContain('insurance');
      expect(await refusal(create('software_engineering', [{ ...ledger, packKey: 'insurance' }]))).toBe(
        'refused: A competency from a domain pack names its pack and version, and no other competency does.',
      );
    } finally {
      await admin.execute(sql`delete from jobs.catalogue_pack where version = 8`);
      await admin.execute(sql`delete from jobs.catalogue_version where version = 8`);
    }
  });

  // SAFETY: mutation check: removed the offeredJobTypes check in insertNewJob -> this test failed (astrology created)
  it('Scenario Outline: Server validation follows the catalogue', async () => {
    expect(await refusal(create('software_engineering'))).toBe('created');
    expect(await refusal(create('astrology'))).toBe('refused: Unknown job type.');
    expect(
      await refusal(
        as((ctx) => jobs.createJob(ctx, { title: 'x', jobType: 'astrology', description: '', synthetic: true })),
      ),
    ).toBe('refused: Unknown job type.');
  });

  it('Scenario: A kept pack competency records the version that seeded it', async () => {
    const { job: created } = await create('software_engineering');
    const [rubric] = (await as((ctx) => jobs.listRubricVersions(ctx, created.id))) ?? [];
    expect(rubric?.competencies).toEqual([
      expect.objectContaining({
        name: 'Ledger and double-entry accounting',
        packKey: 'payments_fintech',
        packVersion: 2,
      }),
    ]);
  });

  it('a retired job type or pack stays where it is but starts no new job or competency', async () => {
    const { job: created } = await create('software_engineering');
    // Version 8 retires Software engineering and Payments and fintech; published by hand, as the editor (AIV-P2-047) will.
    await admin.transaction(async (tx) => {
      await tx.execute(sql`insert into jobs.catalogue_version (version, status, created_by, created_at)
        values (8, 'draft', ${RIYA}, now())`);
      await tx.execute(sql`insert into jobs.catalogue_job_type (version, key, position, label, evidence,
          starter_competencies, state)
        select 8, key, position, label, evidence, starter_competencies,
          case when key = 'software_engineering' then 'archived' else 'published' end
        from jobs.catalogue_job_type where version = 7`);
      await tx.execute(sql`insert into jobs.catalogue_pack (version, key, position, label, state)
        select 8, key, position, label, case when key = 'payments_fintech' then 'archived' else 'published' end from jobs.catalogue_pack where version = 7`);
      await tx.execute(sql`update jobs.catalogue_version set status = 'published', published_by = ${RIYA},
        published_at = now(), reason = 'Retire two entries for the test' where version = 8`);
    });
    expect((await createCatalogueReads(app).getPublishedCatalogue()).version).toBe(8);
    const own: Competency = { ...ledger, origin: 'added_by_recruiter', packKey: null, packVersion: null };
    expect(await refusal(create('software_engineering', [own]))).toBe('refused: Unknown job type.');
    // SAFETY: mutation check: accepted a retired pack without a kept competency in assertValidCompetencies -> this test failed
    expect(await refusal(create('qa_test_automation'))).toBe(
      'refused: A competency from a domain pack names its pack and version, and no other competency does.',
    );
    const saved = as((ctx) =>
      jobs.saveRubric(ctx, created.id, { successStatement: 'Ships reliable work.', competencies: [ledger] }),
    );
    await expect(saved).resolves.toMatchObject({ jobId: created.id });
    expect((await as((ctx) => jobs.getJob(ctx, created.id)))?.jobType).toBe('software_engineering');
  });
});
