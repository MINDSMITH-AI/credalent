import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, migrateModules, MODULES, type Db } from '@credalent/db';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createIdentity } from '@credalent/identity/composition';
import { seedDemo, SEED_ISSUER } from '@credalent/seed';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

// AIV-P1-782: "assessed" is one number wherever it is shown. Every screen's own loader runs on one job of the demo seed,
// on real PostgreSQL as the non-owner aivera_app role, and must count the same people. Synthetic cast only.
const web = vi.hoisted(() => ({ userId: '', db: undefined as unknown }));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({
    PILOT_MODE: 'off',
    APP_ENV: 'local',
    OUTBOUND: 'on',
    AUTH_URL: 'https://credalent.example',
    CV_PARSE_STUCK_MINUTES: 30,
    ADMIN_SECOND_FACTOR: 'off',
    NOTIFICATIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  }),
}));
vi.mock('../../../apps/web/src/server/db.ts', () => ({
  getDb: () => web.db,
  getSideDb: () => web.db,
  getProbeDb: () => web.db,
}));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({
  getSessionUserId: async () => web.userId,
  sessionProof: async () => null,
  getIdentity: () => createIdentity(web.db as Db, { trustedIssuer: SEED_ISSUER }),
}));
vi.mock('../../../apps/web/src/server/rateLimit.ts', () => ({ windowLimiter: () => () => true }));
vi.mock('../../../apps/web/node_modules/next/server.js', () => ({ after: () => {} }));

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const src = join(import.meta.dirname, '../../../apps/web/src');
/** An export of the app. A variable path: the app's own tsconfig checks the file, not this suite's. */
const from = async <T>(path: string, name: string) => ((await import(join(src, path))) as Record<string, T>)[name] as T;
type Loader = (...args: unknown[]) => Promise<never>;
const load = async <T>(path: string, name: string, ...args: unknown[]): Promise<T> =>
  (await from<Loader>(path, name))(...args);

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let gulf: string;
let jobId: string;
const personId = async (name: string) =>
  (
    await admin.execute<{ id: string }>(
      sql`select a.person_id as id from intake.application a join candidates.person p on p.id = a.person_id
        where a.job_id = ${jobId} and p.display_name = ${name}`,
    )
  )[0]?.id ?? '';

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  const urlFor = (role: string) =>
    `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 6 });
  web.db = app;
  gulf = await seedDemo(app, { appEnv: 'local' });
  const [owner] = await admin.execute<{ id: string }>(
    sql`select user_id as id from workspaces.member where workspace_id = ${gulf} and role in ('owner', 'admin') limit 1`,
  );
  web.userId = owner?.id ?? '';
  const [job] = await admin.execute<{ id: string }>(
    sql`select id from jobs.job where workspace_id = ${gulf} and title = 'Senior AI Engineer'`,
  );
  jobId = job?.id ?? '';
  const workspaces = (await from<() => WorkspacesContract>('server/workspace.ts', 'getWorkspaces'))();
  await workspaces.withWorkspace({ userId: web.userId, secondFactor: true }, gulf, (ctx) =>
    workspaces.setConnector(ctx, { enabled: true, reason: 'Synthetic: on for the test' }),
  );
}, 300_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

type Row = {
  personId: string;
  name: string | null;
  stage: string;
  score: unknown;
  noEvidence?: true;
  uncounted?: true;
};
type ToolAnswer = { structuredContent: Record<string, never> };
const ask = async (file: string, tool: string, args: object) => {
  const found = await from<{ call: (caller: object, args: object) => Promise<ToolAnswer> }>(file, tool);
  const grant = { grantId: crypto.randomUUID(), workspaceChosen: true, workspaceId: gulf, scope: 'write' };
  return JSON.parse(
    JSON.stringify((await found.call({ userId: web.userId, ...grant, client: 'Claude' }, args)).structuredContent),
  );
};

/** The two every role on the job sees. */
async function rankingAndHeader() {
  const ranking = await load<{ rows: Row[] }>('features/ranking/services/loadRanking.ts', 'loadRanking', jobId);
  const live = (await from<(rows: Row[]) => Row[]>('features/ranking/domain/ranking.ts', 'liveRows'))(ranking.rows);
  const counted = (await from<(rows: Row[]) => number>('features/ranking/domain/simple.ts', 'countedAssessed'))(live);
  const { facts } = await load<{ facts: { assessed: number; imported: number } }>(
    'features/job-header/services/loadJobHeader.ts',
    'loadJobHeader',
    jobId,
  );
  return {
    live,
    assessed: { ranking: counted, header: facts.assessed },
    people: { ranking: live.length, header: facts.imported },
  };
}

/** Every place's figures for the job: how many are assessed, and where it says so, how many are not, and of how many. */
async function counts() {
  const { live, assessed, people } = await rankingAndHeader();
  const desk = await load<{ jobs: { jobId: string; assessed: number; cvs: number }[] }>(
    'features/desk/services/loadDesk.ts',
    'loadDesk',
  );
  const card = desk.jobs.find((j) => j.jobId === jobId);
  const profile = await load<{ fit: { ranked: number; notAssessed: number } }>(
    'features/evidence-profile/services/loadProfile.ts',
    'loadProfile',
    await personId('Sara Al Qahtani'),
    jobId,
  );
  const addCvs = await load<{ received: number; assessed: number }>(
    'features/import/services/loadAddCvs.ts',
    'loadAddCvs',
    jobId,
  );
  const evidence = await load<{ read: { count: number; total: number } }>(
    'features/job-evidence/services/loadJobEvidence.ts',
    'loadJobEvidence',
    jobId,
  );
  const inWorkspace = await from<(fn: (ctx: WorkspaceContext) => Promise<unknown>) => Promise<{ value: never }>>(
    'server/workspace.ts',
    'inActiveWorkspace',
  );
  const rolesEvidence = await from<
    (ctx: WorkspaceContext) => Promise<{ jobId: string; found: { assessed: number } }[]>
  >('server/insights.ts', 'rolesEvidence');
  const roles: { jobId: string; found: { assessed: number } }[] = (await inWorkspace(rolesEvidence)).value;
  const progress = await ask('features/mcp/services/assessment.ts', 'getJobProgress', { jobId });
  const listed = await ask('features/mcp/services/jobs.ts', 'listJobs', {});
  return {
    live,
    assessed: {
      ...assessed,
      desk: card?.assessed,
      profile: profile.fit.ranked - profile.fit.notAssessed,
      addCvs: addCvs.assessed,
      evidence: evidence.read.count,
      value: roles.find((r) => r.jobId === jobId)?.found.assessed,
      progress: progress.assessed.value,
      listJobs: listed.jobs.find((j: { id: string }) => j.id === jobId)?.assessed,
    },
    people: {
      ...people,
      desk: card?.cvs,
      profile: profile.fit.ranked,
      addCvs: addCvs.received,
      evidence: evidence.read.total,
    },
  };
}
const every = (n: number, of: object) => Object.fromEntries(Object.keys(of).map((k) => [k, n]));
const names = (rows: Row[]) => rows.map((r) => r.name).toSorted();
/** Leaves the person's result on the job citing nothing, as it is stored for someone nothing was found for. */
const citeNothing = async (name: string) =>
  admin.execute(sql`update assessment.result set backed_score = 0, upper_bound = 0,
    competencies = (select jsonb_agg(jsonb_set(jsonb_set(c, '{proven}', (c->'proven') || '{"level":0,"itemIds":[]}'), '{claimItemIds}', '[]')) from jsonb_array_elements(competencies) c)
    where job_id = ${jobId} and candidate_id = ${await personId(name)}`);

// Ten people, no CV on record for any: nine with a result that cites evidence, which counts without a CV, and Sneha held.
it('every screen says 9 of 10 while every result cites something', async () => {
  const { assessed, people } = await counts();
  expect(people).toEqual(every(10, people));
  expect(assessed).toEqual(every(9, assessed));
});

// SAFETY: mutation check: dropped `uncounted` in loadRanking, as it was -> this test failed (the ranking counts Priya)
it('every screen says 6 of 10 once three of the results cite nothing', async () => {
  for (const name of ['Priya Nair', 'Omar Al Suwaidi', 'Maria Santos']) await citeNothing(name);
  // Omar's CV arrived and is not recorded as read yet; Priya is chosen for interview.
  await admin.execute(sql`update intake.application_source s set file_ids = array[gen_random_uuid()] from intake.application a
    where a.id = s.application_id and a.job_id = ${jobId} and a.person_id = ${await personId('Omar Al Suwaidi')}`);
  const { live, assessed, people } = await counts();
  expect(people).toEqual(every(10, people));
  expect(assessed).toEqual(every(6, assessed));
  // Already chosen: listed in the ranked table all the same (AGENTS.md 1.5). The others are named under it.
  expect(names(live.filter((r) => r.noEvidence))).toEqual(['Priya Nair']);
  expect(live.find((r) => r.name === 'Priya Nair')?.uncounted).toBe(true);
  expect(names(live.filter((r) => !r.score && !r.noEvidence))).toEqual([
    'Maria Santos',
    'Omar Al Suwaidi',
    'Sneha Kulkarni',
  ]);
});

// SAFETY: mutation check: read no CV status for an interviewer, as it was -> this test failed (the header says 10)
it("an interviewer's header and ranking agree too", async () => {
  const admins = web.userId;
  const [lina] = await admin.execute<{ id: string }>(
    sql`select user_id as id from workspaces.member where workspace_id = ${gulf} and role = 'hiring_owner' limit 1`,
  );
  await admin.execute(sql`update workspaces.member set role = 'interviewer' where user_id = ${lina?.id ?? ''}`);
  const workspaces = (await from<() => WorkspacesContract>('server/workspace.ts', 'getWorkspaces'))();
  await workspaces.withWorkspace({ userId: admins, secondFactor: true }, gulf, (ctx) =>
    workspaces.grantJobAccess(ctx, { userId: lina?.id ?? '', jobId }),
  );
  web.userId = lina?.id ?? '';
  try {
    const { assessed, people } = await rankingAndHeader();
    expect(assessed).toEqual({ ranking: 6, header: 6 });
    expect(people).toEqual({ ranking: 10, header: 10 });
  } finally {
    web.userId = admins;
  }
});

it('every screen still agrees when someone assessed withdraws', async () => {
  await admin.execute(
    sql`update intake.application set stage = 'withdrawn' where job_id = ${jobId} and person_id = ${await personId('Fatima Al Hammadi')}`,
  );
  const { assessed, people } = await counts();
  expect(people).toEqual(every(9, people));
  expect(assessed).toEqual(every(5, assessed));
});
