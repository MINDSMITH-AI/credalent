import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import {
  indexableJobs,
  JobError,
  toPublicJobJson,
  type Competency,
  type JobsContract,
  type PublicJobsContract,
} from '@credalent/jobs';
import { createApplyReads, createJobs, createListingBackfill, createPublicJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { clientsAsSystem, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P3-002 against real PostgreSQL: the public read model is written by publishing and approval in the workspace
// transaction (as aivera_app) and read with no workspace as aivera_public. Synthetic cast (docs/00-product/personas.md).
// The scenarios build on each other in file order.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin of the demo workspace
const NOW = new Date('2026-11-12T09:00:00.000Z');
/** A wall-clock time in Dubai (UTC+4), the candidate site's zone (AIV-P3-017). */
const dubai = (wallClock: string) => new Date(`${wallClock}+04:00`);

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let publicJobs: PublicJobsContract;
let demo: string;
let sae: string;
let qa: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => workspaces.withWorkspace({ userId: ALEX }, demo, fn);

const SAE_RUBRIC: [string, number, number][] = [
  ['LLM systems in production', 25, 4],
  ['Retrieval and evaluation', 20, 4],
  ['Python service engineering', 15, 3],
  ['Product judgement', 15, 3],
  ['Data privacy by design', 15, 3],
  ['Clear technical writing', 10, 3],
];
const rubricOf = (rows: [string, number, number][]): Competency[] =>
  rows.map(([name, weightPercent, levelNeeded], i) => ({
    name,
    evidenceExpected: 'A shipped system with real users, and their part in it',
    weightPercent,
    levelNeeded,
    type: i < 2 ? 'mandatory' : 'desirable',
    origin: 'from_description',
  }));

/** Saves the rubric and, unless `draft`, sends and approves it. */
async function rubric(jobId: string, competencies: Competency[], draft = false) {
  const version = await as((ctx) => jobs.saveRubric(ctx, jobId, { successStatement: 'Ships.', competencies }));
  if (draft) return;
  await as((ctx) => jobs.submitRubric(ctx, version.id));
  await as((ctx) => jobs.approveRubric(ctx, version.id, 'Synthetic: approved for the test.'));
}

/** Runs `query` as aivera_public, as the public reads do, and returns the PostgreSQL error code ('none' if allowed). */
const asPublicRole = (query: ReturnType<typeof sql>) =>
  app
    .transaction(async (tx) => {
      await tx.execute(sql`set local role aivera_public`);
      await tx.execute(query);
    })
    .then(
      () => 'none',
      (error: { code?: string; cause?: { code?: string } }) => error.cause?.code ?? error.code,
    );

const listed = async () => (await publicJobs.listPublicJobs()).map((j) => j.title);
/** The level the public listing shows for Senior AI Engineer's first competency. */
const level = async () =>
  (await publicJobs.listPublicJobs())
    .find((j) => j.title === 'Senior AI Engineer')
    ?.competencies.find((c) => c.name === 'LLM systems in production')?.levelNeeded;
const slugOf = async (title: string) => (await publicJobs.listPublicJobs()).find((j) => j.title === title)?.slug ?? '';

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  const audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  publicJobs = createPublicJobs(app);
  demo = (
    await workspaces.createWorkspace({
      name: 'Demo Hiring Co',
      company: 'Demo Hiring Co',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
  const create = (title: string, jobType: 'ai_llm_engineering' | 'qa_test_automation', more = {}) =>
    as((ctx) => jobs.createJob(ctx, { title, jobType, description: `${title}, synthetic.`, synthetic: true, ...more }));
  sae = (
    await create('Senior AI Engineer', 'ai_llm_engineering', {
      location: 'DIFC, Dubai',
      payBand: { minMinor: 3_500_000, maxMinor: 4_800_000, currency: 'AED' },
    })
  ).id;
  qa = (await create('QA Automation Engineer', 'qa_test_automation', { location: 'Dubai, hybrid' })).id;
  // Version 1 then version 2 approved, so the job is published on version 2 as the scenario says.
  await rubric(sae, rubricOf(SAE_RUBRIC.map(([n, w]) => [n, w, 3])));
  await rubric(sae, rubricOf(SAE_RUBRIC));
  await rubric(qa, rubricOf(SAE_RUBRIC.map(([, w, l], i) => [`QA competency ${i + 1}`, w, l])));
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Public read model of published jobs', () => {
  it('Scenario: Publishing a job creates its public listing', async () => {
    expect(await listed()).toEqual([]);
    await as((ctx) =>
      jobs.publishJob(ctx, sae, { publicDescriptor: 'A BNPL fintech', contract: 'permanent', workPattern: 'hybrid' }),
    );
    const [job] = await publicJobs.listPublicJobs();
    expect(job).toMatchObject({
      title: 'Senior AI Engineer',
      descriptor: 'A BNPL fintech',
      location: 'DIFC, Dubai',
      payBand: { minMinor: 3_500_000, maxMinor: 4_800_000, currency: 'AED' },
      // AIV-P1-374: "About the job", from the team's own job.
      description: 'Senior AI Engineer, synthetic.',
      contract: 'permanent',
      workPattern: 'hybrid',
      postedAt: NOW,
    });
    expect(job?.slug).toMatch(/^senior-ai-engineer-[0-9a-f]{12}$/);
    expect(job?.competencies).toHaveLength(6);
    // AIV-P1-374: the candidate-facing text only; this rubric states none, so the page words a fallback.
    expect(job?.competencies[0]).toEqual({
      name: 'LLM systems in production',
      candidateEvidence: null,
      levelNeeded: 4,
    });
  });

  // SAFETY: mutation check: toPublicJob returned the stored competencies as is -> this test failed (recruiter text read)
  it("Scenario: Hidden fields never leave the server, the recruiter's rubric wording included (AIV-P1-374)", async () => {
    const found = await publicJobs.findPublicJob(await slugOf('Senior AI Engineer'));
    if (!found?.open) throw new Error('expected an open job');
    const json = JSON.stringify(toPublicJobJson(found.job));
    for (const hidden of ['weight', 'workspace', sae, demo, 'client', 'score', 'candidate"', 'Ships.', 'their part'])
      expect(json).not.toContain(hidden);
    // A listing written before AIV-P1-374 holds the recruiter's wording in its stored competencies: still never read.
    await admin.execute(sql`update jobs.public_job set competencies = jsonb_build_array(jsonb_build_object('name', 'Old',
      'evidenceExpected', 'Something they kept running', 'levelNeeded', 3)) where job_id = ${sae}`);
    const old = await publicJobs.findPublicJob(await slugOf('Senior AI Engineer'));
    expect(old?.open && old.job.competencies).toEqual([{ name: 'Old', candidateEvidence: null, levelNeeded: 3 }]);
    await as((ctx) => jobs.publishJob(ctx, sae, { publicDescriptor: 'A BNPL fintech' }));
  });

  it('Scenario: Pay band not disclosed', async () => {
    await as((ctx) => jobs.publishJob(ctx, qa, { publicDescriptor: 'A logistics platform' }));
    const found = await publicJobs.findPublicJob(await slugOf('QA Automation Engineer'));
    expect(found).toMatchObject({ open: true, job: { payBand: null, location: 'Dubai, hybrid' } });
  });

  it('Scenario: Unpublishing removes the listing at once; the old link says it is no longer open', async () => {
    const slug = await slugOf('Senior AI Engineer');
    await as((ctx) => jobs.unpublishJob(ctx, sae));
    expect(await listed()).toEqual(['QA Automation Engineer']);
    expect(await publicJobs.findPublicJob(slug)).toEqual({ open: false });
    expect(await publicJobs.findPublicJob('no-such-job-000000')).toBeNull();
    // Publishing again reopens the same address, so links shared before keep working.
    await as((ctx) => jobs.publishJob(ctx, sae, { publicDescriptor: 'A BNPL fintech' }));
    expect(await slugOf('Senior AI Engineer')).toBe(slug);
    // Republished without them (as the web preview does), the contract and pattern stated before are kept.
    expect(await publicJobs.findPublicJob(slug)).toMatchObject({
      job: { contract: 'permanent', workPattern: 'hybrid' },
    });
  });

  it('Scenario: A new approved rubric version updates the listing; a draft never appears', async () => {
    await rubric(sae, rubricOf(SAE_RUBRIC.map(([n, w, l], i) => [n, w, i === 0 ? 5 : l])));
    expect(await level()).toBe(5);
    await rubric(sae, rubricOf(SAE_RUBRIC.map(([n, w]) => [n, w, 1])), true);
    expect(await level()).toBe(5);
  });

  // SAFETY: mutation check: GRANT SELECT ON candidates.person TO aivera_public (and USAGE on its schema) -> this test failed
  it('Scenario: The public role cannot read private tables, nor the private columns of its own', async () => {
    for (const query of [
      sql`select * from candidates.person`,
      sql`select * from workspaces.member`,
      sql`select * from jobs.job`,
      sql`select * from jobs.competency`,
      sql`select * from audit.entry`,
      sql`select job_id from jobs.public_job`,
      sql`update jobs.public_job set open = true`,
    ])
      expect(await asPublicRole(query)).toBe('42501');
    expect(await asPublicRole(sql`select slug, title from jobs.public_job`)).toBe('none');
    // AIV-P3-008: the one private column the role may read, to find an open slug's workspace for the apply form.
    expect(await asPublicRole(sql`select workspace_id from jobs.public_job`)).toBe('none');
  });

  // Catalogue-wide, so a table any module adds later (assessment, intake) is covered without editing this test.
  // EXECUTE on functions is left to PostgreSQL's default (PUBLIC); the guard there is that no app function is SECURITY
  // DEFINER, checked below, except the reviewed audit.list_platform_entries (AIV-P2-053), which aivera_public must not
  // be able to execute. TEMPORARY on the database is PUBLIC's default too and reaches no app data.
  // SAFETY: mutation check: GRANT SELECT ON workspaces.client TO aivera_public -> this test failed (named the table)
  // SAFETY: mutation check: GRANT UPDATE (title) ON jobs.public_job TO aivera_public -> this test failed (named the column)
  // SAFETY: mutation check: removed the REVOKE ... FROM PUBLIC on audit.list_platform_entries -> this test failed
  // SAFETY: mutation check: added a second SECURITY DEFINER function, revoked from PUBLIC -> this test failed
  // The upload portal (AIV-P1-041) adds the one other read: a link's hash, workspace, request and expiry.
  it("aivera_public's only privileges are SELECT on public_job's public columns and the portal_token, pack_share, time_offers, candidate_links and live_task_attempt lookup columns", async () => {
    const reach = await admin.execute<{ what: string }>(sql`
      with public_columns(name) as (values ('slug'), ('title'), ('job_type'), ('descriptor'), ('location'),
        ('pay_min_minor'), ('pay_max_minor'), ('pay_currency'), ('description'), ('contract'), ('work_pattern'),
        ('competencies'), ('posted_at'), ('open'), ('paused'), ('listed'), ('applications_open_on'), ('applications_close_on'),
        ('moderation'), ('appealed_at'), ('workspace_id'))
      select 'table ' || n.nspname || '.' || c.relname as what
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname not in ('pg_catalog', 'information_schema')
          and has_table_privilege('aivera_public', c.oid,
            'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
      union all
      select 'column ' || n.nspname || '.' || c.relname || '.' || a.attname
        from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname not in ('pg_catalog', 'information_schema')
          and a.attnum > 0 and not a.attisdropped
          and (has_column_privilege('aivera_public', c.oid, a.attnum, 'INSERT, UPDATE, REFERENCES')
            or (has_column_privilege('aivera_public', c.oid, a.attnum, 'SELECT')
              and not (c.oid = 'jobs.public_job'::regclass and a.attname in (select name from public_columns))
              and not (c.oid = 'evidence.portal_token'::regclass
                and a.attname in ('token_hash', 'workspace_id', 'request_id', 'expires_at'))
              -- The client shortlist link's lookup (AIV-P2-013, decisions grants.sql).
              and not (c.oid = 'decisions.pack_share'::regclass and a.attname in ('token_hash', 'workspace_id', 'id'))
              -- The candidate's choose-a-time link's lookup (AIV-P1-312, interviews grants.sql).
              and not (c.oid = 'interviews.time_offers'::regclass and a.attname in ('token_hash', 'workspace_id'))
              -- The candidate's interview page link's lookup (AIV-P1-199, the same two columns).
              and not (c.oid = 'interviews.candidate_links'::regclass and a.attname in ('token_hash', 'workspace_id'))
              -- The candidate's live task link's lookup (AIV-P2-055, the same two columns).
              and not (c.oid = 'interviews.live_task_attempt'::regclass and a.attname in ('token_hash', 'workspace_id'))))
      union all
      select 'sequence ' || n.nspname || '.' || c.relname
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        -- CASE: the planner may run the privilege check before the relkind filter, and it errors on a non-sequence.
        where case when c.relkind = 'S' then has_sequence_privilege('aivera_public', c.oid, 'USAGE, SELECT, UPDATE') end
      union all
      select 'schema ' || nspname from pg_namespace
        where nspname not in ('pg_catalog', 'information_schema') and nspname not like 'pg_%'
          and (has_schema_privilege('aivera_public', nspname, 'CREATE')
            or (has_schema_privilege('aivera_public', nspname, 'USAGE') and nspname not in ('jobs', 'evidence', 'decisions', 'interviews', 'public')))
      union all
      select 'database create' where has_database_privilege('aivera_public', current_database(), 'CREATE')
      union all
      select 'member of ' || m.roleid::regrole::text from pg_auth_members m where m.member = 'aivera_public'::regrole
      union all
      select 'security definer ' || p.oid::regprocedure::text
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where p.prosecdef and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_%'
          and (p.oid not in ('audit.list_platform_entries(text, uuid, uuid, timestamptz, timestamptz, uuid, int)'::regprocedure,
              'decisions.purge_synthetic_packs(uuid)'::regprocedure,
              -- A person's erasure from the decision packs (AIV-P1-406), executable by aivera_app only.
              'decisions.erase_candidate(uuid, uuid)'::regprocedure)
            or has_function_privilege('aivera_public', p.oid, 'EXECUTE'))
      order by 1`);
    expect([...reach]).toEqual([]);
    expect(await asPublicRole(sql`select slug from jobs.public_job`)).toBe('none');
  });

  it('the app role, in a workspace, still sees only its own workspace in the read model', async () => {
    const other = await workspaces.withWorkspace({ userId: ALEX }, demo, async ({ tx }) => [
      ...(await tx.execute(sql`select count(*)::int as n from jobs.public_job where workspace_id <> ${demo}`)),
    ]);
    expect(other).toEqual([{ n: 0 }]);
  });
});

// AIV-P3-017: when public applications open and close. The clock is set per scenario, in Dubai (UTC+4); the jobs module
// and the candidate site read the same one. Ayesha Perera (admin) and Rami Panel (interviewer) from the synthetic cast.
describe('Feature: Application open and close dates on a job', () => {
  const AYESHA = '0190d4a2-0000-7000-8000-0000000017a1';
  const RAMI = '0190d4a2-0000-7000-8000-0000000017a2';
  let now = dubai('2026-12-10T12:00:00');
  let dated: JobsContract;
  let site: PublicJobsContract;
  let meridian: string;
  let sre: string;
  let slug: string;
  const asAyesha = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) =>
    workspaces.withWorkspace({ userId: AYESHA }, meridian, fn);
  const days = async () => {
    const job = await asAyesha((ctx) => dated.getJob(ctx, sre));
    return { applicationsOpenOn: job?.applicationsOpenOn, applicationsCloseOn: job?.applicationsCloseOn };
  };
  const edit = async (
    change: { applicationsOpenOn?: string | null; applicationsCloseOn?: string | null },
    userId = AYESHA,
  ) =>
    workspaces.withWorkspace({ userId }, meridian, async (ctx) => {
      const job = await dated.getJob(ctx, sre);
      if (!job) throw new Error('expected the job');
      await dated.updateJobDetails(ctx, sre, {
        title: job.title,
        description: job.description,
        location: job.location,
        ...change,
      });
    });
  const workPattern = async () => (await asAyesha((ctx) => dated.getJob(ctx, sre)))?.workPattern;
  const setWorkMode = (userId: string, mode: 'hybrid' | 'remote') =>
    workspaces.withWorkspace({ userId }, meridian, (ctx) =>
      dated.updateJobDetails(ctx, sre, {
        title: 'Senior AI Engineer',
        description: 'Senior AI Engineer, synthetic.',
        location: null,
        workPattern: mode,
      }),
    );
  const listedAt = async (wallClock: string) => {
    now = dubai(wallClock);
    return (await site.listPublicJobs()).some((j) => j.slug === slug);
  };
  const entries = async () => [
    ...(await admin.execute<{ action: string; actor_id: string; before: unknown; after: unknown; occurred_at: string }>(
      sql`select action, actor_id, before, after, occurred_at from audit.entry where subject_id = ${sre} order by seq`,
    )),
  ];

  beforeAll(async () => {
    const audit = createAudit(app, () => now);
    dated = createJobs(workspaces, audit, () => now);
    site = createPublicJobs(app, () => now);
    meridian = (
      await workspaces.createWorkspace({
        name: 'Meridian Talent',
        company: 'Meridian Talent',
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
    sre = (
      await asAyesha((ctx) =>
        dated.createJob(ctx, {
          title: 'Senior AI Engineer',
          jobType: 'ai_llm_engineering',
          description: 'Senior AI Engineer, synthetic.',
          synthetic: true,
        }),
      )
    ).id;
    const version = await asAyesha((ctx) =>
      dated.saveRubric(ctx, sre, { successStatement: 'Ships.', competencies: rubricOf(SAE_RUBRIC) }),
    );
    await asAyesha((ctx) => dated.approveRubric(ctx, version.id, 'Synthetic: approved for the test.'));
    await withWorkspace(app, meridian, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${meridian}, ${RAMI}, 'interviewer', 'active')`,
      ),
    );
    await asAyesha((ctx) => workspaces.grantJobAccess(ctx, { userId: RAMI, jobId: sre }));
  });

  it('Scenario: Set the dates when publishing', async () => {
    now = dubai('2026-12-10T12:00:00');
    const before = await entries();
    // The preview changes nothing.
    await asAyesha((ctx) => dated.getPublicListing(ctx, sre));
    expect(await entries()).toEqual(before);
    expect(await days()).toEqual({ applicationsOpenOn: null, applicationsCloseOn: null });
    await asAyesha((ctx) =>
      dated.publishJob(ctx, sre, {
        publicDescriptor: 'An AI start-up',
        applicationsOpenOn: '2026-12-14',
        applicationsCloseOn: '2026-12-31',
      }),
    );
    expect(await days()).toEqual({ applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2026-12-31' });
    // Written last, after the publication: who, when, and the days before and after.
    const [published, changed] = (await entries()).slice(-2);
    expect(published?.action).toBe('job.published');
    expect(changed && { ...changed, occurred_at: new Date(changed.occurred_at) }).toEqual({
      action: 'job.application_dates_changed',
      actor_id: AYESHA,
      before: { applicationsOpenOn: null, applicationsCloseOn: null },
      after: { applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2026-12-31' },
      occurred_at: now,
    });
    const [row] = await admin.execute<{ slug: string; applications_open_on: string; applications_close_on: string }>(
      sql`select slug, applications_open_on::text, applications_close_on::text from jobs.public_job where job_id = ${sre}`,
    );
    expect(row).toMatchObject({ applications_open_on: '2026-12-14', applications_close_on: '2026-12-31' });
    slug = row?.slug ?? '';
  });

  it('Scenario Outline: The clock decides, at the moment of the request: the list', async () => {
    expect(await listedAt('2026-12-13T23:59:00')).toBe(false);
    expect(await listedAt('2026-12-14T00:00:00')).toBe(true);
    expect(await listedAt('2026-12-31T23:59:00')).toBe(true);
    expect(await listedAt('2027-01-01T00:00:00')).toBe(false);
    // A job with no days is listed whenever it is published, as before.
    expect((await site.listPublicJobs()).map((j) => j.title)).toContain('QA Automation Engineer');
  });

  it('Scenario: The job page after closing; before the open day the same address is no job', async () => {
    now = dubai('2027-01-02T10:00:00');
    expect(await site.findPublicJob(slug)).toMatchObject({
      open: false,
      job: { slug, title: 'Senior AI Engineer', applicationsCloseOn: '2026-12-31' },
    });
    now = dubai('2026-12-13T10:00:00');
    expect(await site.findPublicJob(slug)).toBeNull();
    now = dubai('2026-12-20T10:00:00');
    expect(await site.findPublicJob(slug)).toMatchObject({ open: true, job: { slug } });
  });

  // AIV-P1-785 (F150): a closed job's link says closed; one closed before anyone could see it stays unknown.
  // SAFETY: mutation check: read `open` before the opening day in findBySlug -> this test failed ({ open: false } on 13 December)
  it('a job taken down before its opening day reads as no job, never as a closed one', async () => {
    const setOpen = (open: boolean) =>
      admin.execute(sql`update jobs.public_job set open = ${open} where slug = ${slug}`);
    await setOpen(false);
    now = dubai('2026-12-13T10:00:00');
    expect(await site.findPublicJob(slug)).toBeNull();
    now = dubai('2026-12-20T10:00:00');
    expect(await site.findPublicJob(slug)).toEqual({ open: false });
    await setOpen(true);
  });

  it('Scenario Outline: Dates that make no sense: a close day before the open day, and a past one when publishing', async () => {
    now = dubai('2027-01-02T10:00:00');
    const before = await entries();
    await expect(edit({ applicationsOpenOn: '2027-01-10', applicationsCloseOn: '2027-01-05' })).rejects.toThrow(
      'The closing day cannot be before the opening day.',
    );
    expect(await entries()).toEqual(before);
    await asAyesha((ctx) => dated.unpublishJob(ctx, sre));
    const unpublished = await entries();
    await expect(asAyesha((ctx) => dated.publishJob(ctx, sre, { publicDescriptor: 'An AI start-up' }))).rejects.toThrow(
      new JobError('application_close_past'),
    );
    expect(await entries()).toEqual(unpublished);
    expect(await site.findPublicJob(slug)).toEqual({ open: false });
    expect(await days()).toEqual({ applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2026-12-31' });
    expect(unpublished.slice(0, before.length)).toEqual(before);
    // The database refuses it too, whatever writes it.
    const refused = await admin
      .execute(sql`update jobs.job set applications_close_on = '2026-12-01' where id = ${sre}`)
      .then(
        () => 'none',
        (error: { code?: string; cause?: { code?: string } }) => error.cause?.code ?? error.code,
      );
    expect(refused).toBe('23514');
  });

  it('Scenario: Extending the date reopens applications, at the same address', async () => {
    now = dubai('2027-01-02T10:00:00');
    await asAyesha((ctx) =>
      dated.publishJob(ctx, sre, { publicDescriptor: 'An AI start-up', applicationsCloseOn: '2027-01-15' }),
    );
    expect(await listedAt('2027-01-02T10:00:00')).toBe(true);
    await edit({ applicationsCloseOn: '2027-01-01' });
    expect(await listedAt('2027-01-02T10:00:00')).toBe(false);
    await edit({ applicationsCloseOn: '2027-01-15' });
    expect(await listedAt('2027-01-02T10:00:00')).toBe(true);
    expect(await site.findPublicJob(slug)).toMatchObject({ open: true, job: { applicationsCloseOn: '2027-01-15' } });
    expect((await entries()).at(-1)).toMatchObject({
      action: 'job.application_dates_changed',
      before: { applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2027-01-01' },
      after: { applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2027-01-15' },
    });
  });

  it('setting the same days again writes nothing', async () => {
    const before = await entries();
    await edit({ applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2027-01-15' });
    expect(await entries()).toEqual(before);
  });

  // SAFETY: mutation check: authorised 'job.view' instead of 'job.edit_details' in updateJobDetails -> this test failed
  it('Scenario: Only people who may edit the job: an interviewer is refused and nothing changes', async () => {
    const before = await entries();
    await expect(edit({ applicationsCloseOn: '2027-03-01' }, RAMI)).rejects.toThrow(ForbiddenError);
    expect(await entries()).toEqual(before);
    expect(await days()).toEqual({ applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2027-01-15' });
  });

  // SAFETY: mutation check: authorised 'job.view' instead of 'job.publish' in hideJob and showJob -> this test failed
  it('Scenario: Only people who may publish hide or show a job: an interviewer is refused (AIV-P1-669)', async () => {
    await expect(
      workspaces.withWorkspace({ userId: RAMI }, meridian, (ctx) => dated.hideJob(ctx, sre)),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      workspaces.withWorkspace({ userId: RAMI }, meridian, (ctx) => dated.showJob(ctx, sre)),
    ).rejects.toThrow(ForbiddenError);
  });

  // SAFETY: mutation check: disabled row-level security on jobs.job -> this test failed (the other workspace set the day)
  it('another workspace cannot set them, even with the repository filter removed', async () => {
    // ALEX, admin of another workspace: his job scope reaches every job there, so only the tenant policy stands between.
    const updated = await workspaces.withWorkspace({ userId: ALEX }, demo, ({ tx }) =>
      tx.execute(sql`update jobs.job set applications_close_on = '2027-03-01' where id = ${sre} returning id`),
    );
    expect([...updated]).toEqual([]);
    expect(await days()).toEqual({ applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2027-01-15' });
  });

  // AIV-P1-775. SAFETY: mutation check: `workPattern` left out of changedDetails -> this test failed (no audit entry)
  it('Scenario: Work mode after creation: changed and audited by a recruiter, refused to an interviewer', async () => {
    await setWorkMode(AYESHA, 'hybrid');
    expect(await workPattern()).toBe('hybrid');
    expect(await site.findPublicJob(slug)).toMatchObject({ job: { workPattern: 'hybrid' } });
    expect((await entries()).at(-1)).toMatchObject({
      action: 'job.details_updated',
      actor_id: AYESHA,
      after: { changed: 'workPattern' },
    });
    // Left out keeps it, and writes nothing.
    const before = await entries();
    await edit({});
    expect(await workPattern()).toBe('hybrid');
    expect(await entries()).toEqual(before);
    await expect(setWorkMode(RAMI, 'remote')).rejects.toThrow(ForbiddenError);
    expect(await workPattern()).toBe('hybrid');
  });

  // AIV-P1-775: the day Add a job posts is stored with the new job and audited as a change of days is.
  it('Scenario: A new job keeps the close day it was added with', async () => {
    const job = await asAyesha((ctx) =>
      dated.createJob(ctx, {
        title: 'Platform Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Platform Engineer, synthetic.',
        synthetic: true,
        applicationsCloseOn: '2027-01-31',
      }),
    );
    expect(job.applicationsCloseOn).toBe('2027-01-31');
    expect((await asAyesha((ctx) => dated.getJob(ctx, job.id)))?.applicationsCloseOn).toBe('2027-01-31');
    const actions = await admin.execute<{ action: string }>(
      sql`select action from audit.entry where subject_id = ${job.id} order by seq`,
    );
    expect(actions.map((a) => a.action)).toContain('job.application_dates_changed');
  });
});

// AIV-P5-005: the sitemap's jobs are `listPublicJobs()` through `indexableJobs`, so it leaves out an unpublished job, one
// not open today, one held by the payment rule, and every job while PILOT_MODE is on.
describe('Feature: SEO for public jobs, the sitemap', () => {
  let site: PublicJobsContract;
  let at = NOW;
  const slugs: Record<'open' | 'flagged' | 'unpublished' | 'closed' | 'payments', string> = {
    open: '',
    flagged: '',
    unpublished: '',
    closed: '',
    payments: '',
  };

  const publish = async (key: keyof typeof slugs, title: string, description: string, more = {}) => {
    const { id } = await as((ctx) =>
      jobs.createJob(ctx, { title, jobType: 'ai_llm_engineering', description, synthetic: true, location: 'Dubai' }),
    );
    await rubric(id, rubricOf(SAE_RUBRIC));
    await as((ctx) => jobs.publishJob(ctx, id, { publicDescriptor: 'A synthetic employer', ...more }));
    const [row] = await admin.execute<{ slug: string }>(sql`select slug from jobs.public_job where job_id = ${id}`);
    slugs[key] = row?.slug ?? '';
    return id;
  };
  const sitemapSlugs = async (pilot: boolean) => indexableJobs(await site.listPublicJobs(), pilot).map((j) => j.slug);

  beforeAll(async () => {
    site = createPublicJobs(app, () => at);
    await publish('open', 'Seo Open Engineer', 'Builds the assistant.');
    await publish('flagged', 'Seo Flagged Engineer', 'Applicants pay a AED 200 processing fee');
    await publish('payments', 'Senior Product Manager, Payments', 'Owns pay range and paid leave policy.');
    const gone = await publish('unpublished', 'Seo Unpublished Engineer', 'Builds things.');
    await as((ctx) => jobs.unpublishJob(ctx, gone));
    await publish('closed', 'Seo Closed Engineer', 'Builds more things.', { applicationsCloseOn: '2026-11-20' });
  });

  // SAFETY: mutation check: indexableJobs returned every job -> the flagged-listing and PILOT_MODE tests failed
  it('Scenario: The sitemap lists open published jobs only, and keeps a flagged one out without unpublishing it', async () => {
    const inSitemap = await sitemapSlugs(false);
    expect(inSitemap).toContain(slugs.open);
    // The rule matches the phrasing, not the word "Payments".
    expect(inSitemap).toContain(slugs.payments);
    expect(inSitemap).not.toContain(slugs.flagged);
    expect(inSitemap).not.toContain(slugs.unpublished);
    // The flagged listing is still published: the rule never unpublishes it.
    expect((await site.listPublicJobs()).map((j) => j.slug)).toContain(slugs.flagged);
    expect(inSitemap.every((s) => !s.includes('/candidates/jobs'))).toBe(true);
  });

  it('Scenario: A job not open today is left out once its close day has passed', async () => {
    expect(await sitemapSlugs(false)).toContain(slugs.closed);
    at = dubai('2026-12-01T10:00:00');
    expect(await sitemapSlugs(false)).not.toContain(slugs.closed);
    expect(await sitemapSlugs(false)).toContain(slugs.open);
  });

  it('Scenario: While PILOT_MODE is on the sitemap lists no job', async () => {
    expect(await sitemapSlugs(true)).toEqual([]);
  });
});

/** Saves and approves a rubric through `use`: auto-listing on or off (AIV-P1-668). */
async function approveWith(use: JobsContract, jobId: string, competencies = rubricOf(SAE_RUBRIC)) {
  const version = await as((ctx) => use.saveRubric(ctx, jobId, { successStatement: 'Ships.', competencies }));
  await as((ctx) => use.approveRubric(ctx, version.id, 'Synthetic: approved for the test.'));
}

const slugRow = async (id: string) =>
  (
    await admin.execute<{ public_slug: string | null; hidden: boolean }>(
      sql`select public_slug, hidden_from_candidates as hidden from jobs.job where id = ${id}`,
    )
  )[0];
const audited = async (id: string, action: string) =>
  await admin.execute<{ after: Record<string, unknown> }>(
    sql`select after from audit.entry where action = ${action} and subject_id = ${id} order by seq`,
  );
const events = async (id: string) =>
  [
    ...(await admin.execute<{ type: string }>(
      sql`select type from jobs.outbox where payload->>'jobId' = ${id} and type like 'Job%' order by id`,
    )),
  ].map((r) => r.type);
/** What the version's rows hold for candidates, the listing aside. */
const kept = async (jobId: string) =>
  (
    await admin.execute<{ candidate_evidence: string | null }>(
      sql`select c.candidate_evidence from jobs.competency c join jobs.rubric_version v on v.id = c.rubric_version_id
          where v.job_id = ${jobId} order by c.position`,
    )
  ).map((r) => r.candidate_evidence);
const find = async (title: string) => (await publicJobs.listPublicJobs()).find((j) => j.title === title);

// AIV-P1-668 (owner, 18 Dec 2026): every open job with an approved guide is on the candidate site where sending is on,
// a client's too under the agency's name, never the client's; a recruiter can hide one; a backfill lists the earlier jobs.
describe('Every open job is listed automatically (AIV-P1-668)', () => {
  let auto: JobsContract;
  const CLIENT = 'Synthetic Client Co';
  let clientId: string;
  const make = (title: string, more = {}) =>
    as((ctx) =>
      auto.createJob(ctx, {
        title,
        jobType: 'qa_test_automation',
        description: `${title}, synthetic. For ${CLIENT}.`,
        synthetic: true,
        ...more,
      }),
    );
  beforeAll(async () => {
    auto = createJobs(
      workspaces,
      createAudit(app, () => NOW),
      () => NOW,
      { autoListing: true },
    );
    await as((ctx) => workspaces.setWorkspaceType(ctx, 'agency'));
    clientId = (await as((ctx) => workspaces.addClient(ctx, CLIENT))).id;
  });

  it('Scenario: A new job has its slug at once, and no page until its guide is approved', async () => {
    const id = (await make('Slug At Creation QA Engineer')).id;
    const row = await slugRow(id);
    expect(row?.public_slug).toMatch(/^slug-at-creation-qa-engineer-[0-9a-f]{12}$/);
    expect(await publicJobs.findPublicJob(row?.public_slug ?? '')).toBeNull();
    expect(await listed()).not.toContain('Slug At Creation QA Engineer');
  });

  // SAFETY: mutation check: removed the autoList call in approveRubric -> this test failed
  it('Scenario: Approving lists a non-client job under the workspace name, audited as auto', async () => {
    const id = (await make('Auto Listed QA Engineer')).id;
    await approveWith(auto, id);
    const job = await find('Auto Listed QA Engineer');
    expect(job?.descriptor).toBe('Demo Hiring Co');
    expect(job?.slug).toBe((await slugRow(id))?.public_slug);
    expect((await audited(id, 'job.published'))[0]?.after.via).toBe('auto');
    expect(await events(id)).toEqual(['JobPublished.v1']);
  });

  // SAFETY: mutation check: returned the description for a client's job in toPublicListing -> this test failed
  it("Scenario: A client's job is listed under the agency name and its payload never names the client", async () => {
    const id = (await make('Client QA Engineer', { clientId })).id;
    await approveWith(auto, id);
    const job = await find('Client QA Engineer');
    expect(job?.descriptor).toBe('Demo Hiring Co');
    const payload = JSON.stringify(toPublicJobJson(job as NonNullable<typeof job>)).toLowerCase();
    expect(payload).not.toContain(CLIENT.toLowerCase());
    expect(payload).not.toContain(clientId);
    expect(job?.description).toBeNull();
    // GET /api/public/jobs/[slug] answers with the strict contract, and the page renders the same read model: no client, id, description or weight.
    const found = await publicJobs.findPublicJob(job?.slug ?? '');
    const route = JSON.stringify(found && found.job ? toPublicJobJson(found.job) : null).toLowerCase();
    expect(route).toContain('client qa engineer');
    expect(route).not.toContain(CLIENT.toLowerCase());
    expect(route).not.toContain(clientId);
    expect(route).not.toContain('weight');
    expect(JSON.stringify(found && found.job).toLowerCase()).not.toContain(CLIENT.toLowerCase());
    expect(found && found.job?.description).toBeNull();
  });

  // SAFETY: mutation check: dropped the client-name test from autoListDescriptor -> this test failed
  it('Scenario: A client job whose shown text names the client is not listed, and the approval says so', async () => {
    const id = (await make(`Role for ${CLIENT.toUpperCase()}`, { clientId })).id;
    await approveWith(auto, id);
    expect(await listed()).not.toContain(`Role for ${CLIENT.toUpperCase()}`);
    const [entry] = await admin.execute<{ after: { listing?: string } }>(
      sql`select after from audit.entry where action = 'rubric.approved' and after->>'jobId' = ${id}`,
    );
    expect(entry?.after.listing).toBe('not_listed_names_client');
  });

  /** Approves as the scoring guide's preview does (AIV-P1-781). */
  const confirm = async (jobId: string, evidence: string[], options: { keepOffJobsPage?: boolean } = {}) => {
    const competencies = rubricOf(evidence.map((_, i) => [`Need ${i + 1}`, 100 / evidence.length, 3])).map((c, i) => ({
      ...c,
      evidenceExpected: evidence[i] ?? '',
    }));
    const version = await as((ctx) => auto.saveRubric(ctx, jobId, { successStatement: 'Ships.', competencies }));
    await as((ctx) =>
      auto.approveRubric(ctx, version.id, 'Synthetic: approved for the test.', { ...options, evidenceShown: true }),
    );
  };

  // SAFETY: mutation check: keepOffJobsPage ignored in approveRubric -> this test failed (the job was listed)
  it('Scenario: Approving with "Keep this job off the Jobs page" never lists it, and it can be shown later (F77)', async () => {
    const id = (await make('Kept Off QA Engineer')).id;
    await confirm(id, ['A test suite you can open'], { keepOffJobsPage: true });
    expect(await listed()).not.toContain('Kept Off QA Engineer');
    expect(await events(id)).toEqual([]);
    expect((await audited(id, 'job.hidden'))[0]?.after).toEqual({ hidden: true });
    await as((ctx) => auto.showJob(ctx, id));
    expect(await listed()).toContain('Kept Off QA Engineer');
  });

  // SAFETY: mutation check: the evidenceShown test removed from approveRubric -> this test failed (evidence nobody
  // confirmed for candidates was listed)
  it('Scenario: The public page says what evidence is asked, once an approver confirmed it (F79)', async () => {
    const shown = (await make('Evidence QA Engineer')).id;
    await confirm(shown, ['A test suite for a payments flow', 'A release checklist']);
    expect((await find('Evidence QA Engineer'))?.competencies.map((c) => c.candidateEvidence)).toEqual([
      'A test suite for a payments flow',
      'A release checklist',
    ]);
    await approveWith(auto, (await make('Unconfirmed QA Engineer')).id);
    expect((await find('Unconfirmed QA Engineer'))?.competencies.every((c) => c.candidateEvidence === null)).toBe(true);
  });

  // SAFETY: mutation check: `!job.clientId` removed from approveRubric -> this test failed (the wording was kept as the
  // candidates')
  it("Scenario: A client's job keeps the general sentence, whether or not its evidence names the client (F79)", async () => {
    const id = (await make('Client Evidence QA Engineer', { clientId })).id;
    await confirm(id, [`Tests for ${CLIENT} releases`, 'A release checklist']);
    expect((await find('Client Evidence QA Engineer'))?.competencies.map((c) => c.candidateEvidence)).toEqual([
      null,
      null,
    ]);
    expect(await kept(id)).toEqual([null, null]);
  });

  // No use case changes a job's client; one that did would write the listing again, as an edit does here.
  // SAFETY: mutation check: `job.clientId ? null :` removed from toPublicListing -> this test failed
  it('Scenario: A job that has a client since its approval shows the general sentence from its next listing write (F79)', async () => {
    const id = (await make('Gains Client QA Engineer')).id;
    await confirm(id, ['A test suite for a payments flow']);
    expect((await find('Gains Client QA Engineer'))?.competencies[0]?.candidateEvidence).toBe(
      'A test suite for a payments flow',
    );
    const slug = (await slugRow(id))?.public_slug ?? '';
    const applying = async () => {
      const target = await createApplyReads(app, () => NOW).findApplyTarget(slug);
      return target && 'competencies' in target ? target.competencies.map((c) => c.candidateEvidence) : null;
    };
    expect(await applying()).toEqual(['A test suite for a payments flow']);
    await admin.execute(sql`update jobs.job set client_id = ${clientId} where id = ${id}`);
    // The apply form reads the job itself, so it changes at once.
    // SAFETY: mutation check: the client test removed from findApplyTarget -> this test failed
    expect(await applying()).toEqual([null]);
    await as((ctx) =>
      auto.updateJobDetails(ctx, id, {
        title: 'Gains Client QA Engineer',
        description: 'Synthetic, edited.',
        location: null,
      }),
    );
    const job = await find('Gains Client QA Engineer');
    expect(job?.competencies.map((c) => c.candidateEvidence)).toEqual([null]);
    expect(job?.description).toBeNull();
  });

  // SAFETY: mutation check: dropped the client-name check from writePublicJob -> this test failed
  it('Scenario: Editing a listed client job so its title names the client hides it', async () => {
    const id = (await make('Edited Client QA Engineer', { clientId })).id;
    await approveWith(auto, id);
    expect(await listed()).toContain('Edited Client QA Engineer');
    await as((ctx) =>
      auto.updateJobDetails(ctx, id, {
        title: `Edited Client QA Engineer at ${CLIENT}`,
        description: 'Synthetic.',
        location: null,
      }),
    );
    expect((await publicJobs.listPublicJobs()).map((j) => j.title).join('|')).not.toContain(CLIENT);
    expect((await audited(id, 'job.hidden'))[0]?.after.via).toBe('client_name');
  });

  // SAFETY: mutation check: removed the `autoListing` check in relist -> this test failed
  it('Scenario: Where sending is off (the pilot) nothing is listed', async () => {
    await approveWith(jobs, (await make('Pilot QA Engineer')).id);
    expect(await listed()).not.toContain('Pilot QA Engineer');
  });

  it('Scenario: A job past its close day, or closed, is not listed; reopening lists it again', async () => {
    const past = (await make('Past Close Day QA Engineer')).id;
    await as((ctx) =>
      auto.updateJobDetails(ctx, past, {
        title: 'Past Close Day QA Engineer',
        description: 'Synthetic.',
        location: null,
        applicationsCloseOn: '2026-11-01',
      }),
    );
    await approveWith(auto, past);
    expect(await listed()).not.toContain('Past Close Day QA Engineer');

    const id = (await make('Reopened QA Engineer')).id;
    await approveWith(auto, id);
    await as((ctx) => auto.closeJob(ctx, id, 'Synthetic: role filled.'));
    expect(await listed()).not.toContain('Reopened QA Engineer');
    await as((ctx) => auto.reopenJob(ctx, id, 'Synthetic: role is back.'));
    expect(await listed()).toContain('Reopened QA Engineer');
  });

  // SAFETY: mutation check: dropped the listed filter from listOpen -> this test failed
  it('Scenario: Hiding takes the job off the list and the sitemap but keeps its link; showing lists it again', async () => {
    const id = (await make('Hidden QA Engineer')).id;
    await approveWith(auto, id);
    const slug = (await slugRow(id))?.public_slug ?? '';
    await as((ctx) => auto.hideJob(ctx, id));
    expect(await listed()).not.toContain('Hidden QA Engineer');
    expect(indexableJobs(await publicJobs.listPublicJobs(), false).map((j) => j.slug)).not.toContain(slug);
    // The link still opens, as an unlisted job (the page says noindex).
    const found = await publicJobs.findPublicJob(slug);
    expect(found).toMatchObject({ open: true, job: { unlisted: true } });
    expect(await events(id)).toEqual(['JobPublished.v1', 'JobUnpublished.v1']);
    expect(await audited(id, 'job.hidden')).toHaveLength(1);
    await as((ctx) => auto.hideJob(ctx, id));
    expect(await audited(id, 'job.hidden')).toHaveLength(1);
    await as((ctx) => auto.showJob(ctx, id));
    expect(await listed()).toContain('Hidden QA Engineer');
    expect(await audited(id, 'job.shown')).toHaveLength(1);
  });

  it("Scenario: A hidden job's apply form still takes applications until its close day, a closed job's never", async () => {
    const reads = createApplyReads(app, () => NOW);
    const id = (await make('Hidden Apply QA Engineer')).id;
    await as((ctx) =>
      auto.updateJobDetails(ctx, id, {
        title: 'Hidden Apply QA Engineer',
        description: 'Synthetic.',
        location: null,
        applicationsCloseOn: '2026-12-31',
      }),
    );
    await approveWith(auto, id);
    const slug = (await slugRow(id))?.public_slug ?? '';
    await as((ctx) => auto.hideJob(ctx, id));
    expect(await reads.findApplyTarget(slug)).toMatchObject({ jobId: id });
    expect(await createApplyReads(app, () => new Date('2027-01-05T09:00:00Z')).findApplyTarget(slug)).toEqual({
      closedOn: '2026-12-31',
    });
    await as((ctx) => auto.closeJob(ctx, id, 'Synthetic: role filled.'));
    expect(await reads.findApplyTarget(slug)).toBeNull();
  });

  it("Scenario: A paused workspace's listings stay off, and return when it is reactivated", async () => {
    const id = (await make('Paused QA Engineer')).id;
    await approveWith(auto, id);
    const slug = (await slugRow(id))?.public_slug ?? '';
    await as(({ tx }) => auto.pausePublicListings(tx, demo, true));
    try {
      expect(await listed()).not.toContain('Paused QA Engineer');
      expect(await publicJobs.findPublicJob(slug)).toEqual({ open: false });
    } finally {
      await as(({ tx }) => auto.pausePublicListings(tx, demo, false));
    }
    expect(await listed()).toContain('Paused QA Engineer');
  });

  // SAFETY: mutation check: dropped the client-name check from showJob -> this test failed
  it('Scenario: A hidden client job whose title now names the client is not shown again', async () => {
    const id = (await make('Shown Client QA Engineer', { clientId })).id;
    await approveWith(auto, id);
    await as((ctx) => auto.hideJob(ctx, id));
    await as(({ tx }) => tx.execute(sql`update jobs.job set title = ${`Shown for ${CLIENT}`} where id = ${id}`));
    await expect(as((ctx) => auto.showJob(ctx, id))).rejects.toThrow(JobError);
    expect(await listed()).not.toContain(`Shown for ${CLIENT}`);
    expect((await slugRow(id))?.hidden).toBe(true);
  });

  it('Scenario: A job hidden before its guide is approved is written unlisted, its link working', async () => {
    const id = (await make('Hidden First QA Engineer')).id;
    await as((ctx) => auto.hideJob(ctx, id));
    await approveWith(auto, id);
    expect(await listed()).not.toContain('Hidden First QA Engineer');
    expect(await publicJobs.findPublicJob((await slugRow(id))?.public_slug ?? '')).toMatchObject({ open: true });
  });

  // SAFETY: mutation check: dropped the unpublished-job rule from the backfill -> this test failed
  it('Scenario: The backfill gives slugs, lists once, hides what a recruiter unpublished and spares other workspaces', async () => {
    const old = (await make('Backfilled QA Engineer')).id;
    await approveWith(jobs, old);
    await as(({ tx }) => tx.execute(sql`update jobs.job set public_slug = null where id = ${old}`));
    const off = (await make('Unpublished QA Engineer')).id;
    await approveWith(auto, off);
    await as((ctx) => auto.unpublishJob(ctx, off));
    // A hide made through unpublishJob is not a backfill decision: put the old state back (unpublished, not hidden).
    await as(({ tx }) => tx.execute(sql`update jobs.job set hidden_from_candidates = false where id = ${off}`));
    const closed = (await make('Closed Backfill QA Engineer')).id;
    await approveWith(jobs, closed);
    await as((ctx) => auto.closeJob(ctx, closed, 'Synthetic: role filled.'));

    const other = (
      await workspaces.createWorkspace({
        name: 'Oasis Talent',
        company: 'Oasis Talent',
        hiringFocus: 'QA',
        synthetic: true,
        creatorUserId: ALEX,
      })
    ).id;
    const oasis = await workspaces.withWorkspace({ userId: ALEX }, other, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Oasis QA Engineer',
        jobType: 'qa_test_automation',
        description: 'Synthetic.',
        synthetic: true,
      });
      return job.id;
    });
    const before = await slugRow(oasis);

    const backfill = createListingBackfill(
      app,
      createAudit(app, () => NOW),
      (tx, workspaceId) => clientsAsSystem(tx, workspaceId),
      () => NOW,
    );
    const workspace = [{ id: demo, name: 'Demo Hiring Co' }];
    expect(await backfill(workspace)).toBeGreaterThanOrEqual(1);
    expect((await slugRow(old))?.public_slug).toBeTruthy();
    expect(await listed()).toContain('Backfilled QA Engineer');
    expect(await audited(old, 'job.published')).toHaveLength(1);
    expect((await audited(old, 'job.published'))[0]?.after.via).toBe('backfill');
    expect(await listed()).not.toContain('Unpublished QA Engineer');
    // The person's earlier decision stands: the link stays shut, not reopened by the backfill.
    expect(await publicJobs.findPublicJob((await slugRow(off))?.public_slug ?? '')).toEqual({ open: false });
    expect((await slugRow(off))?.hidden).toBe(true);
    expect((await audited(off, 'job.hidden'))[0]?.after.via).toBe('backfill');
    expect(await listed()).not.toContain('Closed Backfill QA Engineer');
    expect(await backfill(workspace)).toBe(0);
    expect(await audited(off, 'job.hidden')).toHaveLength(1);
    expect(await audited(old, 'job.published')).toHaveLength(1);
    // The other workspace's job is untouched, and row-level security hides its slug from this workspace.
    expect(await slugRow(oasis)).toEqual(before);
    const seen = await as(({ tx }) => tx.execute(sql`select public_slug from jobs.job where id = ${oasis}`));
    expect(seen).toHaveLength(0);
  });

  it('Scenario: A long workspace name is cut to 80 characters', async () => {
    const id = (await make('Long Name QA Engineer')).id;
    await approveWith(jobs, id);
    const backfill = createListingBackfill(
      app,
      createAudit(app, () => NOW),
      (tx, workspaceId) => clientsAsSystem(tx, workspaceId),
      () => NOW,
    );
    await backfill([{ id: demo, name: 'x'.repeat(90) }]);
    expect((await find('Long Name QA Engineer'))?.descriptor).toBe('x'.repeat(80));
  });
});
