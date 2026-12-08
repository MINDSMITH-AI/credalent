import 'server-only';
import { createDb, type Db } from '@credalent/db/client';
import { env } from './env';

let db: Db | undefined;
let budgetDb: Db | undefined;
let probeDb: Db | undefined;

/**
 * The app's main connection pool, as the non-owner aivera_app role (row-level security applies, ADR-005). A request
 * waits at most 10 s for a free connection, then fails with `PoolTimeoutError`; a transaction left idle 240 s (the
 * ingress timeout, so its request is already gone) is ended by PostgreSQL (AIV-P1-421).
 */
export const getDb = (): Db =>
  (db ??= createDb(env().DATABASE_URL, { acquireTimeoutMs: 10_000, idleInTransactionMs: 240_000 }));

/** The AI token budget's own small pool: charging the budget never waits on a request's connection (AIV-P1-421). */
export const getBudgetDb = (): Db => (budgetDb ??= createDb(env().DATABASE_URL, { max: 2, acquireTimeoutMs: 10_000 }));

/** The readiness probe's own connection, so a busy main pool does not take the app out of rotation (AIV-P1-421). */
export const getProbeDb = (): Db => (probeDb ??= createDb(env().DATABASE_URL, { max: 1 }));
