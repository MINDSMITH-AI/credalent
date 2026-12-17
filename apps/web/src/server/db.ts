import 'server-only';
import { createDb, POOLS, type Db } from '@credalent/db/client';
import { env } from './env';

// `shared`: the proxy, the route handlers and the pages are separate bundles of one process, each with its own copy of
// these variables. They use the same connections, so POOLS counts one set for the whole app (AIV-P1-552).
let db: Db | undefined;
let sideDb: Db | undefined;
let probeDb: Db | undefined;

/**
 * The app's main connection pool, as the non-owner aivera_app role (row-level security applies, ADR-005). A request
 * waits at most 10 s for a free connection, then fails with `PoolTimeoutError`; a transaction left idle 240 s (the
 * ingress timeout, so its request is already gone) is ended by PostgreSQL (AIV-P1-421).
 */
export const getDb = (): Db =>
  (db ??= createDb(env().DATABASE_URL, {
    max: POOLS.web.main,
    acquireTimeoutMs: 10_000,
    idleInTransactionMs: 240_000,
    side: getSideDb(),
    shared: 'web.main',
  }));

/**
 * Short work that must never wait on a request's connection: charging the AI token budget (AIV-P1-421), and any
 * transaction opened inside one of the main pool's (AIV-P1-552).
 */
export const getSideDb = (): Db =>
  (sideDb ??= createDb(env().DATABASE_URL, { max: POOLS.web.side, acquireTimeoutMs: 10_000, shared: 'web.side' }));

/**
 * One connection for what every request needs first: the readiness probe, so a busy main pool does not take the app out
 * of rotation (AIV-P1-421), and the session check, whose failure signs the person out (auth.ts, AIV-P1-552).
 */
export const getProbeDb = (): Db =>
  (probeDb ??= createDb(env().DATABASE_URL, { max: POOLS.web.probe, acquireTimeoutMs: 10_000, shared: 'web.probe' }));
