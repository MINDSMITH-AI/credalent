import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, migrateModules, MODULES, type Db, type Tx } from '@credalent/db';
import type { AssessmentContract } from '@credalent/assessment';
import type { CandidatesContract } from '@credalent/candidates';
import type { DecisionsContract } from '@credalent/decisions';
import type { EvidenceContract } from '@credalent/evidence';
import type { InsightsContract } from '@credalent/insights';
import type { IntakeContract } from '@credalent/intake';
import type { InterviewsContract } from '@credalent/interviews';
import type { ApprovedRubricReads, JobsContract } from '@credalent/jobs';
import { log } from '@credalent/observability';
import type { WorkspaceContext } from '@credalent/workspaces';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P1-572: My desk, Inbox, Candidates and Jobs read their lists from indexes. Each page's own server component runs
// against 3 workspaces, 200 jobs and 20,000 applications as the non-owner aivera_app role, and auto_explain hands back the
// plan PostgreSQL used for every statement the page issued: no query is retyped here, so a changed query or a new one is
// checked as it is. Synthetic data only.
// AIV-P1-574: the same pages read in batches. The same harness counts each page's statements, with 50 open jobs and with
// half as many, and holds what the pages show to what they showed while they read once per job.

// The request's session is all that is faked: the recruiter of the first workspace. The database behind it is real.
const web = vi.hoisted(() => ({ userId: '', db: undefined as unknown }));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({
    PILOT_MODE: 'off',
    APP_ENV: 'local',
    OUTBOUND: 'on',
    AUTH_URL: 'https://credalent.example',
    // Storage is configured, so My desk reads its files; nothing here calls it.
    AZURE_STORAGE_BLOB_URL: 'http://127.0.0.1:10000/devstoreaccount1',
    AZURE_STORAGE_EMULATOR: 'on',
    NOTIFICATIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  }),
}));
// The app's modules keep the database they were built with, so what they keep forwards to the one a test has chosen.
vi.mock('../../../apps/web/src/server/db.ts', () => {
  const db = new Proxy({} as Db, {
    get(_target, name) {
      const value: unknown = Reflect.get(web.db as Db, name);
      return typeof value === 'function' ? value.bind(web.db) : value;
    },
  });
  return { getDb: () => db, getSideDb: () => db };
});
vi.mock('../../../apps/web/src/server/auth.ts', async () => {
  const { createIdentity } = await import('@credalent/identity/composition');
  return {
    getSessionUserId: async () => web.userId,
    sessionProof: async () => null,
    getIdentity: () => createIdentity(web.db as Db, { trustedIssuer: 'https://seed.credalent.example' }),
  };
});
// Next gives each request its own React cache and its cookies; outside one, `cache` keeps nothing and cookies() throws.
const request = vi.hoisted(() => ({ kept: new Map<unknown, Map<unknown, unknown>>() }));
vi.mock('../../../apps/web/node_modules/react', async (original) => ({
  ...(await original<object>()),
  // Every cached function of the app takes one argument or none.
  cache: (fn: (arg?: unknown) => unknown) => (arg?: unknown) => {
    const results = request.kept.get(fn) ?? new Map<unknown, unknown>();
    request.kept.set(fn, results);
    if (!results.has(arg)) results.set(arg, fn(arg));
    return results.get(arg);
  },
}));
vi.mock('../../../apps/web/node_modules/next/cache.js', () => ({ revalidatePath: () => {} }));
vi.mock('../../../apps/web/node_modules/next/headers.js', () => ({
  cookies: async () => new Map(),
  headers: async () => new Headers(),
}));

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const seedSql = readFileSync(join(import.meta.dirname, '../fixtures/list-query-plans.sql'), 'utf8');
const src = join(import.meta.dirname, '../../../apps/web/src');

type Server = (...args: unknown[]) => Promise<unknown>;
/** A server function of the app. A variable path: the app's own tsconfig checks the file, not this suite's. */
const run = async (path: string, name: string, ...args: unknown[]) => {
  const server = ((await import(join(src, path))) as Record<string, Server>)[name];
  if (!server) throw new Error(`${path} no longer exports ${name}`);
  return server(...args);
};
const page = (path: string, ...args: unknown[]) => run(`app/(recruiter)/app/${path}/page.tsx`, 'default', ...args);
/** One request to a page: nothing React kept for an earlier one is left. */
const load = <T>(open: () => Promise<T>): Promise<T> => {
  request.kept.clear();
  return open();
};
const everyone = (query: string) =>
  run('features/people/services/searchPeople.ts', 'searchPeople', { query, page: 0, archived: false });

// Members of the first workspace: the viewer, and one of each job-scoped role, granted two of its jobs by name and the jobs
// of one of its clients.
const MEMBERS = {
  recruiter: 'member0@example.com',
  hiring_owner: 'member2@example.com',
  interviewer: 'member12@example.com',
  /** The second workspace's. */
  otherRecruiter: 'member100@example.com',
};
const GRANTED = ['Synthetic role 6', 'Synthetic role 12'] as const;
const GRANTED_CLIENT = 'Client 4';
const signInAs = async (email: string) => {
  const [user] = await admin.execute<{ id: string }>(sql`select id from identity."user" where email = ${email}`);
  web.userId = user?.id ?? '';
};

/** Each page, and the tables the ticket names for it. */
const PAGES = [
  {
    name: 'My desk',
    open: () => page('(desk)'),
    tables: [
      'jobs.job',
      'intake.application',
      'interviews.interview',
      'interviews.time_offers',
      'evidence.request',
      'files.file',
    ],
  },
  { name: 'Inbox', open: () => page('inbox'), tables: ['intake.application'] },
  {
    name: 'Candidates',
    // Both views: the open jobs' candidates, then "All people" as it opens and as a search runs.
    open: async () => {
      await page('candidates/(list)', { searchParams: Promise.resolve({}) });
      await everyone('');
      await everyone('candidate 12');
    },
    tables: ['candidates.person', 'intake.application'],
  },
  { name: 'Jobs', open: () => page('jobs/(list)'), tables: ['jobs.job', 'jobs.rubric_version'] },
];

// A table is large when its rows grow with applications, so scanning it gets slower for every workspace as any of them
// grows: the seed gives each of those 5,000 rows or more. The tables the ticket names are held to it whatever their size.
// The rest (packs, shares, members, settings, insights' read models: at most 2,700 rows in a few dozen pages) cost
// PostgreSQL less to read whole than through an index, so a scan of one is right, not a defect.
const LARGE_ROWS = 5_000;

type Plan = {
  'Node Type': string;
  Schema?: string;
  'Relation Name'?: string;
  'Index Name'?: string;
  'Index Cond'?: string;
  Plans?: Plan[];
};
const nodes = (plan: Plan): Plan[] => [plan, ...(plan.Plans ?? []).flatMap(nodes)];
const table = (node: Plan) => `${node.Schema}.${node['Relation Name']}`;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
/** The same seed with half as many jobs and applications. */
let half: { admin: Db; app: Db };
let large: Set<string>;
let oneRow: Set<string>;
const notices: string[] = [];

const urlFor = (role: string, database = container.getDatabase()) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${database}`;
const appOn = (database?: string) =>
  drizzle({
    connection: { url: urlFor('aivera_app', database), onnotice: (notice) => notices.push(notice['message'] ?? '') },
  });

/** The statements `open` issued, each with the plan it ran with. */
async function plansOf(open: () => Promise<unknown>) {
  notices.length = 0;
  await load(open);
  return notices.flatMap((message) => {
    if (!message.startsWith('duration: ')) return [];
    const { 'Query Text': query, Plan: plan } = JSON.parse(message.slice(message.indexOf('{'))) as {
      'Query Text': string;
      Plan: Plan;
    };
    return [{ query, plan, nodes: nodes(plan) }];
  });
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  await admin.$client.unsafe('create database half template aivera');
  const halfUri = new URL(container.getConnectionUri());
  halfUri.pathname = '/half';
  half = { admin: createDb(halfUri.href, { max: 1 }), app: appOn('half') };
  await half.admin.$client.unsafe('set seed.jobs = 100');
  for (const db of [half.admin, admin]) {
    await db.$client.unsafe(seedSql);
    // ANALYZE as the ticket asks, and VACUUM with it, as autovacuum does on a live database: an index-only scan needs both.
    await db.$client.unsafe('vacuum analyze');
  }
  await admin.execute(sql`
    insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
    select gen_random_uuid(), workspace_id, u.id, j.id, u.id from identity."user" u, jobs.job j
    where u.email in (${MEMBERS.hiring_owner}, ${MEMBERS.interviewer}) and j.title in (${GRANTED[0]}, ${GRANTED[1]})`);
  await admin.execute(sql`
    insert into workspaces.job_grant (id, workspace_id, user_id, client_id, granted_by)
    select gen_random_uuid(), c.workspace_id, u.id, c.id, u.id from identity."user" u, workspaces.client c
    join workspaces.workspace w on w.id = c.workspace_id
    where u.email in (${MEMBERS.hiring_owner}, ${MEMBERS.interviewer}) and w.name = 'Agency 0' and c.name = ${GRANTED_CLIENT}`);
  // Only a superuser may set these, so the role carries them: every statement's plan comes back as a notice.
  for (const setting of [
    `session_preload_libraries = 'auto_explain'`,
    'auto_explain.log_min_duration = 0',
    'auto_explain.log_verbose = on',
    `auto_explain.log_format = 'json'`,
    `auto_explain.log_level = 'notice'`,
  ])
    await admin.$client.unsafe(`alter role aivera_app set ${setting}`);
  app = appOn();
  web.db = app;
  await signInAs(MEMBERS.recruiter);
  const sized = await admin.execute<{ name: string }>(
    sql`select relnamespace::regnamespace || '.' || relname as name from pg_class where relkind = 'r' and relpersistence = 'p' and relnamespace <> 'pg_catalog'::regnamespace and reltuples >= ${LARGE_ROWS}`,
  );
  large = new Set([...sized.map((t) => t.name), ...PAGES.flatMap((p) => p.tables)]);
  const unique = await admin.execute<{ name: string }>(
    sql`select relname as name from pg_index join pg_class on oid = indexrelid where indisunique and indnkeyatts = 1`,
  );
  oneRow = new Set(unique.map((i) => i.name));
  // The seed's dates are fixed, so the pages' clock is too: which interviews are past decides how many rows a plan expects.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-17T08:00:00.000Z') });
}, 300_000);

afterAll(async () => {
  vi.useRealTimers();
  await half?.app.$client.end();
  await half?.admin.$client.end();
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe("Scenario Outline: Each page's queries use an index", () => {
  // SAFETY: mutation check: dropped interviews.time_offers_workspace_idx -> My desk and Jobs failed
  // SAFETY: mutation check: dropped files.file_uploader_idx -> My desk and Jobs failed
  // SAFETY: mutation check: dropped evidence.cv_parse_candidate_idx -> Inbox, My desk and Jobs failed
  // SAFETY: mutation check: dropped candidates.person_live_idx -> Candidates failed; person_merged_into_idx -> the same
  // SAFETY: mutation check: removed "is not null" from searchPeople's merged records -> Candidates failed
  // SAFETY: mutation check: ordered searchPeople by id alone and dropped person_workspace_id_key, so a page walked the whole
  // primary key -> Candidates failed
  // SAFETY: mutation check: dropped insights.hire, so My desk's hires card failed and was only logged -> My desk and Jobs failed
  it.each(PAGES)(
    '$name: an index serves the workspace filter of every read of a large table, and none is scanned',
    async ({ open, tables }) => {
      const logged = vi.spyOn(log, 'error').mockClear();
      const plans = await plansOf(open);
      // My desk logs a failed "interviews per hire" read and renders without it: its queries would be missing here.
      expect(logged).not.toHaveBeenCalled();
      const read = plans.filter((p) => p.nodes.some((n) => large.has(table(n))));
      // The page did read what the ticket names, and row-level security is in the plan of each of those reads.
      expect([...new Set(read.flatMap((p) => p.nodes.map(table)))]).toEqual(expect.arrayContaining(tables));
      expect(read.filter((p) => !JSON.stringify(p.plan).includes('app.workspace_id')).map((p) => p.query)).toEqual([]);

      const scanned = read.flatMap((p) =>
        p.nodes.filter((n) => n['Node Type'] === 'Seq Scan' && large.has(table(n))).map((n) => [table(n), p.query]),
      );
      expect(scanned).toEqual([]);
      // Every index read is bounded by the workspace, or finds one row by a unique column (a primary key). One with no
      // condition walks the whole index, every workspace's rows with it.
      const unbounded = read.flatMap((p) =>
        p.nodes
          .filter(
            (n) =>
              n['Index Name'] &&
              !(n['Index Cond'] && oneRow.has(n['Index Name'])) &&
              !/workspace_id/.test(n['Index Cond'] ?? ''),
          )
          .map((n) => [n['Index Name'], p.query]),
      );
      expect(unbounded).toEqual([]);
      // One page of a list comes in index order. A list with no limit returns every row it sorts, so its sort is fine.
      const sorted = read.filter(
        (p) => p.plan['Node Type'] === 'Limit' && p.nodes.some((n) => /Sort/.test(n['Node Type'])),
      );
      expect(sorted.map((p) => p.query)).toEqual([]);
    },
    120_000,
  );
});

// Every table a batched read of AIV-P1-574 reads, large or not.
const BATCHED = [
  'jobs.job',
  'jobs.rubric_version',
  'jobs.competency',
  'intake.application',
  'intake.application_source',
  'assessment.result',
  'assessment.first_pass',
  'assessment.interview_change',
  'evidence.cv_parse',
  'evidence.source',
  'evidence.mapping',
  'evidence.mapping_failure',
  'evidence.item',
  'evidence.competency_link',
  'evidence.request',
  'decisions.pack',
  'decisions.pack_member',
  'candidates.person',
  'candidates.merge',
  'interviews.interview',
  'interviews.scorecard_drafts',
];

describe('Scenario: Tenancy is unchanged', () => {
  // SAFETY: mutation check: disabled row-level security on assessment.first_pass, and on jobs.job -> this test failed
  // SAFETY: mutation check: disabled row-level security on files.file -> this test failed (13,300 other rows)
  it("with no workspace filter, row-level security returns only the workspace's rows of every large table", async () => {
    // The app's own request context: the workspace, the member's role and their job scope, as the pages run.
    await run(
      'server/workspace.ts',
      'inActiveWorkspace',
      async ({ tx, workspaceId }: { tx: Tx; workspaceId: string }) => {
        for (const name of new Set([...large, ...BATCHED])) {
          const [rows] = await tx.execute<{ own: number; others: number }>(
            sql`select count(*) filter (where workspace_id = ${workspaceId})::int as own, count(*) filter (where workspace_id <> ${workspaceId})::int as others from ${sql.raw(name)}`,
          );
          expect({ name, others: rows?.others }).toEqual({ name, others: 0 });
          expect(rows?.own, name).toBeGreaterThan(0);
        }
      },
    );
  });
});

type Element = { type?: { name?: string }; props?: Record<string, unknown> & { children?: unknown } };
/** The props a page gave its client component of this name. */
const shown = (element: unknown, name: string): Record<string, unknown> | undefined => {
  if (Array.isArray(element)) return element.map((child) => shown(child, name)).find(Boolean);
  const { type, props } = (element ?? {}) as Element;
  return type?.name === name ? props : props?.children ? shown(props.children, name) : undefined;
};
const desk = () => run('features/desk/services/loadDesk.ts', 'loadDesk') as Promise<Record<string, unknown[]>>;
const jobsPage = async () => {
  const { header, rows, clients } = shown(await page('jobs/(list)'), 'JobsListClient') ?? {};
  return { header, rows, clients } as Record<string, unknown[]>;
};
const layout = async () => {
  const shell = (await run('app/(recruiter)/app/layout.tsx', 'default', { children: null })) as Element;
  const { counts, interviewsDue, clients, workspaces } = shell.props ?? {};
  return { counts, interviewsDue, clients, workspaces };
};
const inContext = <T>(read: (ctx: WorkspaceContext) => Promise<T>) =>
  run('server/workspace.ts', 'inActiveWorkspace', read) as Promise<{ value: T }>;

const queriesOf = async (open: () => Promise<unknown>) => {
  const texts = (await plansOf(open)).map((p) => p.query);
  const repeated = [...Map.groupBy(texts, (text) => text)]
    .map(([text, all]) => `${all.length} x ${text.replaceAll(/\s+/g, ' ').slice(0, 200)}`)
    .toSorted((a, b) => Number.parseInt(b) - Number.parseInt(a));
  return { count: texts.length, mostRepeated: repeated.slice(0, 5).join('\n') };
};

const kinds = (items: unknown[] = []) =>
  Object.fromEntries([...Map.groupBy(items as { kind: string }[], (i) => i.kind)].map(([k, all]) => [k, all.length]));

const keys = (found: ReadonlyMap<string, unknown>) => [...found.keys()];

const module = async <T>(name: string, getter: string) => (await run(`server/${name}.ts`, getter)) as T;

const openJobs = () =>
  admin.execute<{ id: string; own: boolean; granted: boolean }>(sql`
    select j.id, w.name = 'Agency 0' as own,
      w.name = 'Agency 0' and (j.title in (${GRANTED[0]}, ${GRANTED[1]}) or c.name = ${GRANTED_CLIENT}) as granted
    from jobs.job j join workspaces.workspace w on w.id = j.workspace_id join workspaces.client c on c.id = j.client_id
    where j.stage = 'collecting_evidence' and (w.name = 'Agency 0' or j.title = 'Synthetic role 1')`);

type Ids = readonly string[];
const jobs = () => module<JobsContract>('jobs', 'getJobs');
const intake = () => module<IntakeContract>('intake', 'getIntake');
const assessment = () => module<AssessmentContract>('assessment', 'getAssessment');
const evidence = () => module<EvidenceContract>('evidence', 'getEvidence');
const decisions = () => module<DecisionsContract>('decisions', 'getDecisions');
const interviews = () => module<InterviewsContract>('interviews', 'getInterviews');
const candidates = () => module<CandidatesContract>('people', 'getCandidates');
type Read = (ctx: WorkspaceContext, ids: Ids) => Promise<Ids>;
/** Every batched read, as the jobs it answered for. `refused`: the job-scoped roles it answers nothing at all. */
const READS: { name: string; read: Read; refused?: ('hiring_owner' | 'interviewer')[] }[] = [
  { name: 'jobs.jobsFor', read: async (ctx, ids) => keys(await (await jobs()).jobsFor(ctx, 'candidate.view', ids)) },
  {
    name: 'jobs.jobsFor, for an action that is not theirs',
    read: async (ctx, ids) => keys(await (await jobs()).jobsFor(ctx, 'pack.prepare', ids)),
    refused: ['hiring_owner', 'interviewer'],
  },
  {
    name: 'jobs.listApprovedRubrics',
    read: async (ctx, ids) => keys(await (await jobs()).listApprovedRubrics(ctx, ids)),
  },
  {
    name: 'intake.listApplicationsForJobs',
    read: async (ctx, ids) => keys(await (await intake()).listApplicationsForJobs(ctx, ids)),
  },
  {
    name: 'intake.listNewApplicationsForJobs',
    read: async (ctx, ids) => keys(await (await intake()).listNewApplicationsForJobs(ctx, ids)),
  },
  {
    name: 'intake.countApplicationsForJobs',
    read: async (ctx, ids) => keys(await (await intake()).countApplicationsForJobs(ctx, ids)),
  },
  {
    name: 'assessment.listRankings',
    read: async (ctx, ids) => Object.keys(await (await assessment()).listRankings(ctx, ids)),
  },
  {
    name: 'assessment.listApplicantRankings',
    read: async (ctx, ids) => Object.keys(await (await assessment()).listApplicantRankings(ctx, ids)),
  },
  {
    name: 'assessment.listFirstPassesForJobs',
    read: async (ctx, ids) => keys(await (await assessment()).listFirstPassesForJobs(ctx, ids)),
  },
  {
    name: 'decisions.listPacksForJobs',
    read: async (ctx, ids) => keys(await (await decisions()).listPacksForJobs(ctx, ids)),
    refused: ['interviewer'],
  },
  {
    name: 'evidence.listCvStatusesForJobs',
    // Asked for each job's real applicants: the jobs with one whose CV it found.
    read: async (ctx, ids) => {
      const applied = await admin.execute<{ job_id: string; people: string[] }>(
        sql`select job_id, array_agg(person_id::text) as people from intake.application where stage = 'new' group by job_id`,
      );
      const of = new Map(applied.filter((a) => ids.includes(a.job_id)).map((a) => [a.job_id, a.people]));
      const found = await (await evidence()).listCvStatusesForJobs(ctx, of);
      return keys(found).filter((id) => found.get(id)?.some((status) => status.cv));
    },
    refused: ['hiring_owner', 'interviewer'],
  },
  {
    name: 'evidence.listOpenRequestsForJobs',
    read: async (ctx, ids) => keys(await (await evidence()).listOpenRequestsForJobs(ctx, ids)),
    refused: ['hiring_owner', 'interviewer'],
  },
  {
    name: 'candidates.getPeople',
    read: async (ctx, ids) => keys(await (await candidates()).getPeople(ctx, ids)),
    refused: ['hiring_owner', 'interviewer'],
  },
  {
    name: 'candidates.contactEmailsOf',
    read: async (ctx, ids) => keys(await (await candidates()).contactEmailsOf(ctx, ids)),
    refused: ['hiring_owner', 'interviewer'],
  },
  {
    name: 'interviews.listInterviews',
    read: async (ctx, ids) =>
      [
        ...(await (await interviews()).listInterviews(ctx, 'ongoing')),
        ...(await (await interviews()).listInterviews(ctx, 'completed')),
      ].flatMap((i) => (ids.includes(i.jobId) ? [i.jobId] : [])),
  },
];

const triage = async () =>
  ((await load(desk))['you'] as { kind: string; count: number }[]).find((i) => i.kind === 'triage')?.count ?? 0;
const ownJobs = async () => ((await load(desk))['jobs'] as { jobId: string }[]).map((j) => j.jobId);

const jobHeader = async (jobId = '') =>
  (await load(() => run('features/job-header/services/loadJobHeader.ts', 'loadJobHeader', jobId))) as object;

describe('AIV-P1-574: the pages read in batches', () => {
  const COUNTED = [
    { name: 'My desk', open: () => page('(desk)'), limit: 100 },
    { name: 'Jobs', open: () => page('jobs/(list)'), limit: 120 },
    { name: 'Inbox', open: () => page('inbox'), limit: 50 },
    {
      name: 'Candidates, live view',
      open: () => page('candidates/(list)', { searchParams: Promise.resolve({}) }),
      limit: 50,
    },
    { name: 'the recruiter layout', open: layout, limit: 50 },
  ];

  // SAFETY: mutation check: read listPacks once per open job again in loadDesk -> My desk and Jobs failed, both limits
  it.each(COUNTED)(
    'Scenario Outline: $name stays under $limit queries with 50 open jobs, and runs no more than with half as many',
    async ({ open, limit }) => {
      const full = await queriesOf(open);
      web.db = half.app;
      const small = await queriesOf(open).finally(() => (web.db = app));
      expect(small.count, 'the page ran').toBeGreaterThan(10);
      expect(full.count, full.mostRepeated).toBeLessThanOrEqual(limit);
      expect(full.count, full.mostRepeated).toBeLessThanOrEqual(small.count);
    },
  );

  // What each page shows on the seed, recorded at d2652e871 (PR #1648), whose loaders still read once per job: `all`
  // is a digest of everything shown, the rest says what moved when it differs.
  // SAFETY: mutation check: dropped the current-applicants filter from listApplicantRankings -> all four failed
  // SAFETY: mutation check: in listTimeOffers, let anyone interview, and then ignored the bookings, the drafts and the
  // application's stage, one at a time -> the recruiter's two failed each time
  describe('Scenario: Every page shows the same figures and rows', () => {
    const plain = (value: unknown): unknown => {
      if (value instanceof Map) return [...value].map(plain).toSorted((a, b) => String(a).localeCompare(String(b)));
      if (value instanceof Set) return [...value].toSorted();
      if (value instanceof Date || value === null || typeof value !== 'object') return value;
      return Array.isArray(value)
        ? value.map(plain)
        : Object.fromEntries(
            Object.entries(value)
              .toSorted(([a], [b]) => a.localeCompare(b))
              .map(([key, each]) => [key, plain(each)]),
          );
    };
    const digest = (value: unknown) =>
      createHash('sha256')
        .update(JSON.stringify(plain(value)))
        .digest('hex')
        .slice(0, 16);
    const deskFigures = async () => {
      const data = await load(desk);
      const { you, others, answered, clientsReceived, hires } = data;
      return {
        all: digest(data),
        you: kinds(you),
        offers: Object.entries(
          Object.groupBy((you ?? []) as { undelivered?: boolean }[], (i) => `${i.undelivered}`),
        ).map(([undelivered, all]) => `${undelivered}: ${all?.length}`),
        others: kinds(others),
        answered: answered?.length,
        clientsReceived: clientsReceived?.length,
        hires,
        jobs: (data['jobs'] ?? []).slice(0, 8),
      };
    };
    const jobsFigures = async () => {
      const data = await load(jobsPage);
      return { all: digest(data), jobs: data['rows']?.length, header: data['header'], rows: data['rows']?.slice(0, 8) };
    };
    const listFigures = async (open: () => Promise<unknown>, lists: string[]) => {
      const data = (await load(open)) as Record<string, unknown[]>;
      return {
        all: digest(data),
        ...Object.fromEntries(lists.map((list) => [list, data[list]?.length])),
        first: lists[0] && data[lists[0]]?.slice(0, 3),
      };
    };

    it.each(['recruiter', 'hiring_owner', 'interviewer'] as const)(
      'My desk, Jobs and the sidebar of a %s',
      async (role) => {
        await signInAs(MEMBERS[role]);
        try {
          expect({
            desk: await deskFigures(),
            jobs: await jobsFigures(),
            layout: await load(layout),
          }).toMatchSnapshot();
        } finally {
          await signInAs(MEMBERS.recruiter);
        }
      },
      120_000,
    );

    it('Inbox, Candidates, Interviews and Value of a recruiter', async () => {
      expect({
        inbox: await listFigures(
          async () => shown(await page('inbox'), 'InboxClient')?.['data'],
          ['rows', 'worth', 'jobs'],
        ),
        candidates: await listFigures(
          () => run('features/people/services/loadPeople.ts', 'loadPeople'),
          ['people', 'jobs'],
        ),
        // They share toInterviewRows, listTimeOffers and the hires reading with My desk.
        interviews: await listFigures(
          () => run('features/interviews/services/loadInterviews.ts', 'loadInterviews'),
          ['ongoing', 'completed', 'cancelled'],
        ),
        value: digest(
          await inContext(async (ctx) =>
            ((await run('server/insights.ts', 'getInsights')) as InsightsContract).getDashboard(ctx),
          ),
        ),
      }).toMatchSnapshot();
    }, 120_000);
  });

  // SAFETY: mutation check: removed authorize from jobsFor -> "for an action that is not theirs" failed; from
  // listCvStatusesForJobs, and from listOpenRequestsForJobs -> theirs failed
  // SAFETY: mutation check: removed authorize from getPeople, and from contactEmailsOf -> theirs failed (a hiring
  // owner was answered)
  // SAFETY: mutation check: removed the workspace and job-scope filter from jobAccess -> still passed (RLS); with row-level
  // security on jobs.job disabled too -> every read through jobsFor failed
  describe("Scenario Outline: A batched read keeps the member's job scope and the workspace", () => {
    it.each(READS)('$name answers for the jobs the member is granted, and no other', async ({ read, refused }) => {
      const asked = await openJobs();
      const granted = asked.filter((j) => j.granted).map((j) => j.id);
      // Two by job and six by client, of 43 of their workspace and one of another.
      expect([granted.length, asked.filter((j) => j.own).length, asked.length]).toEqual([8, 43, 44]);
      try {
        for (const role of ['hiring_owner', 'interviewer'] as const) {
          await signInAs(MEMBERS[role]);
          const answered = inContext((ctx) =>
            read(
              ctx,
              asked.map((j) => j.id),
            ),
          );
          if (refused?.includes(role)) await expect(answered, role).rejects.toThrow('forbidden()');
          else expect([...new Set((await answered).value)].toSorted(), role).toEqual(granted.toSorted());
        }
      } finally {
        await signInAs(MEMBERS.recruiter);
      }
    });

    it('a recruiter is answered for every job of their workspace, and nothing of another', async () => {
      const asked = await openJobs();
      const own = asked.filter((j) => j.own).map((j) => j.id);
      for (const { name, read } of READS.filter((r) => !r.name.startsWith('candidates.'))) {
        const { value } = await inContext((ctx) =>
          read(
            ctx,
            asked.map((j) => j.id),
          ),
        );
        expect([...new Set(value)].toSorted(), name).toEqual(own.toSorted());
      }
      // The people of the other workspace, by their ids.
      const [theirs] = await admin.execute<{ id: string }>(
        sql`select p.id from candidates.person p join workspaces.workspace w on w.id = p.workspace_id where w.name = 'Agency 1' limit 1`,
      );
      const { value } = await inContext(async (ctx) => ({
        people: (await (await candidates()).getPeople(ctx, [theirs?.id ?? ''])).size,
        emails: await (await candidates()).contactEmailsOf(ctx, [theirs?.id ?? '']),
      }));
      expect(value).toEqual({ people: 0, emails: new Map([[theirs?.id, []]]) });
    });
  });

  // The batched reads replace one read per job, so each must say of every job what that read says.
  // SAFETY: mutation check: dropped the interview changes from `rankings` in assessment -> this test failed
  // SAFETY: mutation check: counted an item another job's run made in withoutLinks -> this test failed (25 not "nothing found")
  it('each batched read gives every open job exactly what its one-job read gives', async () => {
    await inContext(async (ctx) => {
      const ids = (await (await jobs()).listJobs(ctx)).filter((j) => j.stage !== 'closed').map((j) => j.id);
      const same = async <T>(name: string, batched: (id: string) => T | undefined, one: (id: string) => Promise<T>) => {
        for (const id of ids) expect(batched(id), `${name} of ${id}`).toEqual(await one(id));
      };
      const { listApplicationsForJob, listNewApplications, countApplications, ...applied } = await intake();
      const applications = await applied.listApplicationsForJobs(ctx, ids);
      await same(
        'applications',
        (id) => applications.get(id),
        (id) => listApplicationsForJob(ctx, id),
      );
      const fresh = await applied.listNewApplicationsForJobs(ctx, ids);
      await same(
        'new applications',
        (id) => fresh.get(id),
        (id) => listNewApplications(ctx, id),
      );
      const counts = await applied.countApplicationsForJobs(ctx, ids);
      await same(
        'count',
        (id) => counts.get(id),
        (id) => countApplications(ctx, id),
      );

      const { listRanking, listFirstPasses, ...assessed } = await assessment();
      const rankings = await assessed.listApplicantRankings(ctx, ids);
      await same(
        'ranking',
        (id) => rankings[id],
        (id) => listRanking(ctx, id),
      );
      const marked = Object.values(rankings).flatMap((r) =>
        r.status === 'ranked' ? r.rows.flatMap((row) => row.skills) : [],
      );
      expect(marked.some((skill) => skill.interview)).toBe(true);
      const passes = await assessed.listFirstPassesForJobs(ctx, ids);
      await same(
        'first passes',
        (id) => passes.get(id),
        (id) => listFirstPasses(ctx, id),
      );

      const packs = await (await decisions()).listPacksForJobs(ctx, ids);
      await same(
        'packs',
        (id) => packs.get(id),
        async (id) => (await decisions()).listPacks(ctx, id),
      );
      const peopleOf = new Map([...fresh].map(([id, all]) => [id, [...new Set(all.map((a) => a.personId))]]));
      const statuses = await (await evidence()).listCvStatusesForJobs(ctx, peopleOf);
      await same(
        'CV statuses',
        (id) => statuses.get(id),
        async (id) => (await evidence()).listCvStatuses(ctx, id, peopleOf.get(id) ?? []),
      );
      expect([...statuses.values()].flat().filter((s) => s.nothingFound)).toHaveLength(1);
      const requests = await (await evidence()).listOpenRequestsForJobs(ctx, ids);
      await same(
        'open requests',
        (id) => new Set(requests.get(id)),
        async (id) => new Set(await (await evidence()).listOpenRequests(ctx, id)),
      );
      const rubrics = await (await jobs()).listApprovedRubrics(ctx, ids);
      const reads = (await run('server/jobs.ts', 'getApprovedRubricReads')) as ApprovedRubricReads;
      await same(
        'rubric',
        (id) => rubrics.get(id) ?? null,
        async (id) => {
          const rubric = await reads.approvedRubric(ctx.tx, ctx.workspaceId, id);
          return (
            rubric && {
              jobId: id,
              id: rubric.id,
              competencies: rubric.competencies.map(({ id: c, name }) => ({ id: c, name })),
            }
          );
        },
      );
    });
  });

  // z.uuid() takes either case and PostgreSQL compares them alike, but a Map of rows is keyed by the stored id.
  // SAFETY: mutation check: looked the one job (or person) up by the id as asked in intake, evidence, assessment, candidates and
  // loadJobHeader -> this test failed each time
  it('a one-job read answers an upper-case job id as it answers the stored one', async () => {
    const [job] = await admin.execute<{ id: string }>(sql`select id from jobs.job where title = 'Synthetic role 6'`);
    await inContext(async (ctx) => {
      const id = job?.id ?? '';
      const { listNewApplications, countApplications, ...applied } = await intake();
      const asked = (await listNewApplications(ctx, id)).map((a) => a.personId);
      const { countAssessed, ...assessed } = await assessment();
      const { listPacks } = await decisions();
      const { listCvStatuses, listOpenRequests } = await evidence();
      const reads: Record<string, (jobId: string) => Promise<unknown>> = {
        applications: (jobId) => applied.listApplicationsForJob(ctx, jobId),
        'new applications': (jobId) => listNewApplications(ctx, jobId),
        'applications counted': async (jobId) => ({ count: await countApplications(ctx, jobId) }),
        ranking: (jobId) => assessed.listRanking(ctx, jobId),
        'evidence by competency': (jobId) => assessed.evidenceByCompetency(ctx, jobId),
        'first passes': (jobId) => assessed.listFirstPasses(ctx, jobId),
        assessed: async (jobId) => Object.values(await countAssessed(ctx, [jobId])),
        packs: (jobId) => listPacks(ctx, jobId),
        'open requests': (jobId) => listOpenRequests(ctx, jobId),
        'CV statuses': (jobId) => listCvStatuses(ctx, jobId, asked),
      };
      for (const [name, read] of Object.entries(reads)) {
        const stored = await read(id);
        expect(JSON.stringify(stored).length, name).toBeGreaterThan(3);
        expect(await read(id.toUpperCase()), name).toEqual(stored);
      }
      // A person's id too: the address an email goes to, and the same statuses, each with the id as asked.
      const statuses = await listCvStatuses(ctx, id, asked);
      const upper = asked.map((person) => person.toUpperCase());
      expect(await listCvStatuses(ctx, id, upper)).toEqual(
        statuses.map((status, i) => ({ ...status, candidateId: upper[i] })),
      );
      const { contactEmails } = await candidates();
      const addresses = await contactEmails(ctx, asked[0] ?? '');
      expect(addresses).toHaveLength(1);
      expect(await contactEmails(ctx, upper[0] ?? '')).toEqual(addresses);
    });
    // The job page, whose id comes from the URL.
    const stored = await jobHeader(job?.id);
    expect(stored).not.toHaveProperty('missing');
    expect(await jobHeader(job?.id.toUpperCase())).toEqual(stored);
  });

  // Last: they change the half-size seed.
  describe('One server process, several requests', () => {
    beforeAll(() => {
      web.db = half.app;
    });
    afterAll(async () => {
      web.db = app;
      await signInAs(MEMBERS.recruiter);
    });

    // SAFETY: mutation check: kept loadDesk's answer, and then activeWorkspaceOf's, in a module-level variable -> this failed
    it('Scenario: Nothing read is kept after the request', async () => {
      const first = await ownJobs();
      const before = await triage();
      await signInAs(MEMBERS.otherRecruiter);
      const second = await ownJobs();
      expect(second.length).toBeGreaterThan(0);
      expect(second.filter((id) => first.includes(id))).toEqual([]);

      const [arrived] = await half.admin.execute<{ id: string }>(sql`
        insert into intake.application (id, workspace_id, person_id, job_id, stage, received_at)
        select gen_random_uuid(), a.workspace_id, a.person_id, ${first[0] ?? ''}, 'new', now()
        from intake.application a where a.workspace_id = (select workspace_id from jobs.job where id = ${first[0] ?? ''})
          and a.stage = 'interview' and a.job_id <> ${first[0] ?? ''} limit 1 returning id`);
      await half.admin.execute(sql`
        insert into intake.application_source (id, workspace_id, application_id, source, received_at, file_ids, links)
        select gen_random_uuid(), workspace_id, id, 'email', now(), '{}', '{}' from intake.application where id = ${arrived?.id ?? ''}`);
      await signInAs(MEMBERS.recruiter);
      expect(await triage()).toBe(before + 1);
    }, 120_000);

    // AIV-P1-711: the cards and the sidebar count every due scorecard the viewer may see; My desk lists the ones the
    // viewer fills in, which is the cards' `scorecardsToFill` (#1810).
    it("Scenario: the Jobs cards' scorecards due are the sidebar's and My desk's, and a job not granted has no card", async () => {
      await half.admin.execute(sql`
        update interviews.interview set status = 'scheduled', scheduled_at = '2026-12-15T08:00:00Z', interviewer_user_id = ${web.userId}
        where id in (select distinct on (v.job_id) v.id from interviews.interview v join jobs.job j on j.id = v.job_id
          where j.stage = 'collecting_evidence' and v.status = 'to_schedule'
            and j.workspace_id = (select id from workspaces.workspace where name = 'Agency 0') order by v.job_id, v.id limit 3)`);
      type Row = { id: string; interviews: { scorecardsDue: number; scorecardsToFill: number } | null };
      const cards = (await load(jobsPage))['rows'] as Row[];
      const total = (key: 'scorecardsDue' | 'scorecardsToFill') =>
        cards.reduce((sum, row) => sum + (row.interviews?.[key] ?? 0), 0);
      expect(total('scorecardsToFill')).toBeGreaterThanOrEqual(3);
      expect((await load(layout)).interviewsDue).toBe(total('scorecardsDue'));
      expect(kinds((await load(desk))['you'])['scorecard']).toBe(total('scorecardsToFill'));

      await signInAs(MEMBERS.hiring_owner);
      const granted = (await load(jobsPage))['rows'] as Row[];
      await signInAs(MEMBERS.recruiter);
      const allowed = await half.admin.execute<{ id: string }>(sql`
        select j.id from jobs.job j join workspaces.workspace w on w.id = j.workspace_id join workspaces.client c on c.id = j.client_id
        where w.name = 'Agency 0' and (j.title in (${GRANTED[0]}, ${GRANTED[1]}) or c.name = ${GRANTED_CLIENT})`);
      expect(granted.length).toBeGreaterThan(0);
      expect(granted.length).toBeLessThan(cards.length);
      expect(granted.map((row) => row.id).toSorted()).toEqual(allowed.map((job) => job.id).toSorted());
    }, 120_000);

    // SAFETY: mutation check: listOpenRequests looked its one job up by the id as asked -> this test failed (4 still open)
    it('closing a job named by an upper-case id still closes its open evidence requests', async () => {
      const [job] = await half.admin.execute<{ id: string }>(
        sql`select id from jobs.job where title = 'Synthetic role 9'`,
      );
      const open = async () =>
        (
          await half.admin.execute(
            sql`select id from evidence.request where job_id = ${job?.id ?? ''} and status <> 'closed'`,
          )
        ).length;
      expect(await open()).toBe(4);
      const input = { jobId: job?.id.toUpperCase(), reopen: false, reason: 'Synthetic: role filled.' };
      expect(await run('features/job-header/services/closeJob.ts', 'closeJob', input)).toEqual({ ok: true });
      expect(await open()).toBe(0);
    });

    it('Scenario Outline: a hiring owner has no Inbox, and a paused workspace lists its jobs with nothing to act on', async () => {
      await signInAs(MEMBERS.hiring_owner);
      await expect(load(() => page('inbox'))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
      await signInAs(MEMBERS.recruiter);
      // In-house, because a paused agency's Jobs page is a 403 already: listing its clients is not a read. #293 will lock
      // a paused workspace's members out completely, and replaces this scenario.
      await half.admin.execute(sql`update workspaces.workspace set status = 'suspended', type = 'in_house'`);
      const rows = (await load(jobsPage))['rows'] as { needsYou: number }[];
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.filter((row) => row.needsYou > 0)).toEqual([]);
    });
  });
});
