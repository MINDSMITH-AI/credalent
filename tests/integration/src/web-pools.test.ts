import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import {
  createDb,
  isReachable,
  migrateModules,
  MODULES,
  POOLS,
  PoolTimeoutError,
  withWorkspace,
  type Db,
} from '@credalent/db';
import { createAiTokenBudget, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-421: the web's pools against real PostgreSQL as the non-owner aivera_app role: a pool whose connections are
// all held in transactions, the acquire timeout, the budget store's and the readiness probe's own pools, and the idle
// transaction cut. The pools are built as apps/web/src/server/db.ts builds them; that file's wiring is its unit test.
// The explanation's three steps under 10 concurrent views are in assessment-worker.test.ts. Synthetic data only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';

let container: StartedPostgreSqlContainer;
let admin: Db;
const pools: Db[] = [];
let DEMO: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const pool = (options: Parameters<typeof createDb>[1] = {}) => {
  const db = createDb(urlFor('aivera_app'), options);
  pools.push(db);
  return db;
};

/** Holds `count` of the pool's connections in open transactions, as a model call inside `ctx.tx` did, until released. */
async function hold(db: Db, count: number) {
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  let open = 0;
  const held = Array.from({ length: count }, () =>
    withWorkspace(db, DEMO, async () => {
      open++;
      await released;
    }),
  );
  const allOpen = () => open === count;
  for (let i = 0; i < 250 && !allOpen(); i++) await new Promise((r) => setTimeout(r, 20));
  expect(open).toBe(count);
  return async () => {
    release();
    await Promise.all(held);
  };
}

/** A file of the web app, loaded by path: its own tsconfig and `@/` alias type it, not this package's. */
const web = (path: string) => import(/* @vite-ignore */ join(import.meta.dirname, '../../../apps/web', path));

/** `promise`'s value, or 'still waiting' when it has not settled within `ms`. */
const within = <T>(promise: Promise<T>, ms: number) =>
  Promise.race([promise, new Promise<'still waiting'>((r) => setTimeout(r, ms, 'still waiting'))]);

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  const app = pool({ max: 1 });
  const workspaces = createWorkspaces(app, createAudit(app));
  DEMO = (
    await workspaces.createWorkspace({
      name: 'Demo Hiring Co',
      company: 'Demo Hiring Co',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
});

afterAll(async () => {
  await Promise.all(pools.map((db) => db.$client.end()));
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: The issue is reproduced', () => {
  it('with every connection held in a transaction and no acquire timeout, a request for an 11th never returns', async () => {
    expect('AIV-P1-769 proof').toBe('this shard fails');
    const before = pool({ max: 10 });
    const release = await hold(before, 10);
    const eleventh = withWorkspace(before, DEMO, async () => 'answered');
    expect(await within(eleventh, 1_500)).toBe('still waiting');
    await release();
    expect(await eleventh).toBe('answered');
  });
});

describe('Scenario: Pool acquire timeout fails fast', () => {
  // SAFETY: mutation check: dropped `acquireTimeoutMs` from createDb (no `acquiring`) -> this test failed (still waiting)
  // SAFETY: mutation check: removed `if (gaveUp) throw` in `acquiring` -> this test failed (the late transaction ran)
  it('another request fails with PoolTimeoutError after the acquire time, naming no value; the late transaction runs nothing', async () => {
    // One connection, so the check below queues behind the late transaction until it has finished.
    const main = pool({ max: 1, acquireTimeoutMs: 500 });
    const release = await hold(main, 1);
    let ran = false;
    const started = Date.now();
    const late = withWorkspace(main, DEMO, async () => {
      ran = true;
    }).catch((e: unknown) => e);
    try {
      const error = await within(late, 3_000);
      expect(error).toBeInstanceOf(PoolTimeoutError);
      expect(Date.now() - started).toBeLessThan(1_500);
      expect((error as Error).message).toBe('No database connection was free within 500 ms');
    } finally {
      await release();
    }
    // The queued transaction got its connection after the caller gave up: it rolled back without running.
    await main.execute(sql`select 1`);
    expect(ran).toBe(false);
    expect(await withWorkspace(main, DEMO, async () => 'free again')).toBe('free again');
  });
});

describe('Scenario: Budget store and readiness have their own small pools', () => {
  it('with the main pool saturated, the budget is charged on its pool and the probe answers on its own', async () => {
    const main = pool({ max: 2, acquireTimeoutMs: 500 });
    const budget = createAiTokenBudget(pool({ max: 2, acquireTimeoutMs: 500 }));
    const probe = pool({ max: 1 });
    const release = await hold(main, 2);
    try {
      await budget.add(DEMO, '2026-12-08', 1_500);
      expect(await budget.spentToday(DEMO, '2026-12-08')).toMatchObject({ spent: 1_500 });
      expect(await isReachable(probe, 2_000)).toBe(true);
      // The main pool is still saturated: the same charge on it fails fast.
      await expect(createAiTokenBudget(main).add(DEMO, '2026-12-08', 1)).rejects.toBeInstanceOf(PoolTimeoutError);
    } finally {
      await release();
    }
  });
});

describe('Scenario: Idle transactions are cut', () => {
  // SAFETY: mutation check: dropped `idle_in_transaction_session_timeout` from the connection options -> this test failed (the transaction committed)
  it('PostgreSQL ends a session idle in its transaction past the timeout, and the pool reconnects', async () => {
    const db = pool({ max: 1, idleInTransactionMs: 300 });
    const idle = withWorkspace(db, DEMO, async (tx) => {
      await new Promise((r) => setTimeout(r, 900));
      await tx.execute(sql`select 1`);
    });
    await expect(idle).rejects.toThrow();
    expect(await withWorkspace(db, DEMO, async (tx) => (await tx.execute(sql`select 1 as one`))[0])).toEqual({
      one: 1,
    });
  });
});

// Auth.js deletes the session cookie when its jwt callback throws, and the callback reads the database on every request.
describe('Scenario: A busy main pool signs nobody out (AIV-P1-552)', () => {
  // SAFETY: mutation check: read sessionsValidAfter on getDb() -> this test failed (it waited on the main pool)
  // SAFETY: mutation check: read the workspace's session limits on getDb() -> this test failed (the same)
  it("the proxy's session check answers on its own connection while every main connection is held", async () => {
    const secret = 'e2e-only-not-a-secret-e2e-only-not-a-secret';
    Object.assign(process.env, {
      APP_ENV: 'local',
      DATABASE_URL: urlFor('aivera_app'),
      AUTH_SECRET: secret,
      AUTH_ENTRA_ISSUER: 'https://tenant.credalent.example/v2.0',
      AUTH_ENTRA_CLIENT_ID: 'credalent-test',
      AUTH_ENTRA_CLIENT_SECRET: 'test-only',
    });
    const { getDb, getSideDb, getProbeDb } = (await web('src/server/db.ts')) as Record<string, () => Db>;
    const { RECRUITER, sessionProxy } = await web('src/server/auth.ts');
    const { encode } = await web('node_modules/next-auth/jwt.js');
    const { NextRequest } = await web('node_modules/next/server.js');
    if (!getDb || !getSideDb || !getProbeDb) throw new Error('a web pool is missing');
    pools.push(getDb(), getSideDb(), getProbeDb());
    // Signed in two hours ago, so the workspace's session limits are due to be read as well.
    const at = Math.floor(Date.now() / 1000);
    const token = { sub: ALEX, signedInAt: at - 7200, checkedAt: at - 7200, lastSeen: at - 60 };
    const value = await encode({ token, secret, salt: RECRUITER.cookie, maxAge: 3600 });
    const open = (): Promise<Response> =>
      sessionProxy(
        new NextRequest('https://app.credalent.example/app', { headers: { cookie: `${RECRUITER.cookie}=${value}` } }),
        {},
      );
    await open(); // loads the modules, so the time below is the check's own
    const release = await hold(getDb(), POOLS.web.main);
    try {
      const response = await within(open(), 5_000);
      if (response === 'still waiting') throw new Error('the session check waited on the main pool');
      expect(response.headers.get('location')).toBeNull();
      const cookie = response.headers.getSetCookie().find((c) => c.startsWith(`${RECRUITER.cookie}=`));
      expect(cookie).toMatch(/=ey/);
    } finally {
      await release();
    }
  });
});
