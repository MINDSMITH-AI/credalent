import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, migrateModules, MODULES, type Db, type Tx } from '@credalent/db';
import { log } from '@credalent/observability';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P1-572: My desk, Inbox, Candidates and Jobs read their lists from indexes. Each page's own server component runs
// against 3 workspaces, 200 jobs and 20,000 applications as the non-owner aivera_app role, and auto_explain hands back the
// plan PostgreSQL used for every statement the page issued: no query is retyped here, so a changed query or a new one is
// checked as it is. Synthetic data only.

// The request's session is all that is faked: the recruiter of the first workspace. The database behind it is real.
const web = vi.hoisted(() => ({ userId: '', db: undefined as unknown }));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({
    PILOT_MODE: 'off',
    APP_ENV: 'local',
    OUTBOUND: 'on',
    AUTO_LIST_JOBS: 'off',
    AUTH_URL: 'https://credalent.example',
    // Storage is configured, so My desk reads its files; nothing here calls it.
    AZURE_STORAGE_BLOB_URL: 'http://127.0.0.1:10000/devstoreaccount1',
    AZURE_STORAGE_EMULATOR: 'on',
    NOTIFICATIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  }),
}));
vi.mock('../../../apps/web/src/server/db.ts', () => ({ getDb: () => web.db }));
vi.mock('../../../apps/web/src/server/auth.ts', async () => {
  const { createIdentity } = await import('@credalent/identity/composition');
  return {
    getSessionUserId: async () => web.userId,
    sessionProof: async () => null,
    getIdentity: () => createIdentity(web.db as Db, { trustedIssuer: 'https://seed.credalent.example' }),
  };
});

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
const everyone = (query: string) =>
  run('features/people/services/searchPeople.ts', 'searchPeople', { query, page: 0, archived: false });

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
let large: Set<string>;
let oneRow: Set<string>;
const notices: string[] = [];

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

/** The statements `open` issued, each with the plan it ran with. */
async function plansOf(open: () => Promise<unknown>) {
  notices.length = 0;
  await open();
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
  await admin.$client.unsafe(seedSql);
  // ANALYZE as the ticket asks, and VACUUM with it, as autovacuum does on a live database: an index-only scan needs both.
  await admin.$client.unsafe('vacuum analyze');
  // Only a superuser may set these, so the role carries them: every statement's plan comes back as a notice.
  for (const setting of [
    `session_preload_libraries = 'auto_explain'`,
    'auto_explain.log_min_duration = 0',
    'auto_explain.log_verbose = on',
    `auto_explain.log_format = 'json'`,
    `auto_explain.log_level = 'notice'`,
  ])
    await admin.$client.unsafe(`alter role aivera_app set ${setting}`);
  app = drizzle({
    connection: { url: urlFor('aivera_app'), onnotice: (notice) => notices.push(notice['message'] ?? '') },
  });
  web.db = app;
  const [viewer] = await admin.execute<{ user_id: string }>(
    sql`select user_id from workspaces.active_workspace join workspaces.workspace w on w.id = workspace_id order by w.name limit 1`,
  );
  web.userId = viewer?.user_id ?? '';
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
});

afterAll(async () => {
  vi.useRealTimers();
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

describe('Scenario: Tenancy is unchanged', () => {
  // SAFETY: mutation check: disabled row-level security on files.file -> this test failed (13,300 other rows)
  it("with no workspace filter, row-level security returns only the workspace's rows of every large table", async () => {
    // The app's own request context: the workspace, the member's role and their job scope, as the pages run.
    await run(
      'server/workspace.ts',
      'inActiveWorkspace',
      async ({ tx, workspaceId }: { tx: Tx; workspaceId: string }) => {
        for (const name of large) {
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
