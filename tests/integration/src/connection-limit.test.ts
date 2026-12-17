import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createSearchIndex } from '@credalent/ai/search';
import { createAudit } from '@credalent/audit/composition';
import { createDb, migrateModules, MODULES, POOLS, uuidv7, withWorkspace, type Db } from '@credalent/db';
import { createAiTokenBudget, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-552: the web's and the worker's pools on an app login with the CONNECTION LIMIT infra/scripts/bootstrap-db.sh
// sets (23), entering aivera_app through the URL's `role` as on Azure. One set of pools a process is what the web app has:
// its bundles share them (apps/web/src/server/db.ts and its test). With the worker's former pools (22 to 26, and 2 for the
// search index) this login refused the index's connections with 53300 after the driver's 30 s of retries, in the driver
// frame seen on test. Synthetic data only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const NONE = { names: [], emails: [], phones: [] };
const ai = { embed: async () => ({ embedding: Array.from({ length: 3072 }, () => 0.1) }) } as never;

let container: StartedPostgreSqlContainer;
let admin: Db;
let workspaceId: string;
const pools: Db[] = [];

const urlFor = (login: string, query = '') =>
  `postgres://${login}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}${query}`;
const pool = (options: Parameters<typeof createDb>[1]) => {
  const db = createDb(urlFor('credalent_test_app', '?role=aivera_app'), options);
  pools.push(db);
  return db;
};
/** One app's main pool with its side pool, as apps/web/src/server/db.ts and apps/backend/worker/src/main.ts build them. */
const appPools = ({ main, side }: { main: number; side: number }) => {
  const sideDb = pool({ max: side, acquireTimeoutMs: 10_000 });
  return { main: pool({ max: main, acquireTimeoutMs: 10_000, side: sideDb }), side: sideDb };
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  await admin.$client.unsafe(`
    create role credalent_test_app login password 'local_dev_only' connection limit 23;
    grant aivera_app to credalent_test_app with inherit false, set true;
    grant connect on database aivera to credalent_test_app`);
  const setup = createDb(urlFor('aivera_app'), { max: 1 });
  workspaceId = (
    await createWorkspaces(setup, createAudit(setup)).createWorkspace({
      name: 'Demo Hiring Co',
      company: 'Demo Hiring Co',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
  await setup.$client.end();
});

// Each test starts with the login's 23 connections free.
afterEach(async () => void (await Promise.all(pools.splice(0).map((db) => db.$client.end()))));
afterAll(async () => {
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Deploy overlap does not exhaust connections', () => {
  // SAFETY: mutation check: POOLS.worker.main 34 -> this test failed (23 of 83 open: the login refused the rest)
  it("the old and the new revision's web and worker run at their maximums with an owner's job, and nothing is refused", async () => {
    const revisions = [1, 2].map(() => ({
      web: appPools(POOLS.web),
      probe: pool({ max: POOLS.web.probe, acquireTimeoutMs: 10_000 }),
      worker: appPools(POOLS.worker),
    }));
    const oneOff = pool({ max: 1 });
    // The most each could hold at once: every main connection in a transaction, then every other pool's.
    const { promise: released, resolve: release } = Promise.withResolvers<void>();
    let open = 0;
    const all: [Db, number][] = [
      [oneOff, 1],
      ...revisions.flatMap(({ web, probe, worker }): [Db, number][] => [
        [web.main, POOLS.web.main],
        [web.side, POOLS.web.side],
        [probe, POOLS.web.probe],
        [worker.main, POOLS.worker.main],
        [worker.side, POOLS.worker.side],
      ]),
    ];
    const held = all.flatMap(([db, max]) =>
      Array.from({ length: max }, () =>
        withWorkspace(db, workspaceId, async () => {
          open++;
          await released;
        }),
      ),
    );
    const most = all.reduce((n, [, max]) => n + max, 0);
    // A refused connection is retried for 30 s by the driver before it fails, so "all open" is the proof, not "no error yet".
    const allOpen = () => open === most;
    for (let i = 0; i < 400 && !allOpen(); i++) await pause(20);
    const [seen] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_stat_activity where usename = 'credalent_test_app'`,
    );
    release();
    expect({ open, seen: seen?.n }).toEqual({ open: most, seen: most });
    expect(most).toBeLessThanOrEqual(23);
    await Promise.all(held);
  });
});

describe('Scenario: A delivery never waits for another delivery', () => {
  // SAFETY: mutation check: built the main pool without `side` -> this test failed (PoolTimeoutError: every delivery held one connection and waited for a second)
  it('more deliveries than connections, each charging the AI budget inside its transaction, all finish', async () => {
    const worker = appPools(POOLS.worker);
    const budget = createAiTokenBudget(worker.main);
    const deliveries = Array.from({ length: 18 }, () =>
      withWorkspace(worker.main, workspaceId, async () => {
        await pause(50);
        await budget.add(workspaceId, '2026-12-17', 10);
      }),
    );
    await Promise.all(deliveries);
    expect(await budget.spentToday(workspaceId, '2026-12-17')).toMatchObject({ spent: 180 });
  });

  it('the search index writes and replaces 3072-dimension vectors through the limited login, with more documents than connections', async () => {
    const worker = appPools(POOLS.worker);
    const index = createSearchIndex({ db: worker.main, ai, now: () => new Date('2026-12-17T09:00:00Z') });
    const owners = Array.from({ length: 12 }, () => uuidv7());
    const indexAll = (text: string) =>
      Promise.all(owners.map((id) => index.indexDocument(workspaceId, 'evidence', id, text, NONE)));
    await indexAll('Eval harness, 412 of 460 commits');
    await indexAll('Eval harness, 420 of 468 commits');
    const [chunks] = await withWorkspace(worker.main, workspaceId, (tx) =>
      tx.execute<{ n: number }>(sql`select count(*)::int as n from search.chunk`),
    );
    expect(chunks?.n).toBe(owners.length);
  });
});
