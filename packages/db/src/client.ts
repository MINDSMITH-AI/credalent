import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { drizzle, PostgresJsSession, PostgresJsTransaction } from 'drizzle-orm/postgres-js';
import { PgPreparedQuery } from 'drizzle-orm/pg-core/session';
import postgres from 'postgres';
import { entraToken } from './entraToken.ts';

export type Db = ReturnType<typeof drizzle>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * A failed query that is safe to log (AGENTS.md 1.2): the SQL text with its `$n` placeholders, the PostgreSQL error
 * `code`, `constraint`, `table`, `schema` and `routine`, never the bound values. The server's message and detail are
 * dropped too, since some (invalid input, duplicate key detail) echo a value. `routine` tells a privilege refusal from a
 * trigger's RAISE.
 */
export class DbQueryError extends Error {
  override name = 'DbQueryError';
  readonly query: string;
  readonly code: string | undefined;
  readonly constraint: string | undefined;
  readonly table: string | undefined;
  readonly schema: string | undefined;
  readonly routine: string | undefined;

  constructor(query: string, cause: unknown) {
    const {
      code,
      constraint_name: constraint,
      table_name: table,
      schema_name: schema,
      routine,
    } = (cause ?? {}) as Record<string, string | undefined>;
    super(`Failed query (${code ?? 'no code'}${constraint ? `, ${constraint}` : ''}): ${query}`);
    this.query = query;
    this.code = code;
    this.constraint = constraint;
    this.table = table;
    this.schema = schema;
    this.routine = routine;
  }
}

function redact(error: unknown): unknown {
  if (error instanceof DrizzleQueryError) return new DbQueryError(error.query, error.cause);
  // postgres-js attaches the query and its values (hidden) to errors that bypass drizzle's wrapper and reject the
  // transaction or savepoint itself: a lost connection, BEGIN or COMMIT failing, a failed query the callback swallowed.
  if (error instanceof Error && 'parameters' in error)
    return new DbQueryError(String(Reflect.get(error, 'query')), error);
  return error;
}

// drizzle-orm 0.45 has no hook for query errors and builds DrizzleQueryError with the params in its message and as a
// property. Every query, in or out of a transaction and in the migrator, runs through queryWithCache; the two
// transaction methods (outer and savepoint) cover the rest.
function redactErrors(prototype: object, method: string) {
  const target = prototype as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const original = target[method];
  // A drizzle upgrade must run tests/integration/src/query-errors.test.ts; this guard only proves the methods exist.
  if (typeof original !== 'function') throw new Error(`drizzle-orm changed: ${method} no longer redacts query errors`);
  target[method] = function (this: unknown, ...args: unknown[]) {
    return original.apply(this, args).catch((error: unknown) => {
      throw redact(error);
    });
  };
}
redactErrors(PgPreparedQuery.prototype, 'queryWithCache');
redactErrors(PostgresJsSession.prototype, 'transaction');
redactErrors(PostgresJsTransaction.prototype, 'transaction');

/**
 * Sent at connection start (milliseconds): a lock wait ends with 55P03 and a runaway statement with 57014, a
 * DbQueryError without the bound values, instead of holding a pooled connection for ever (AIV-P1-088). Neither counts
 * the time a transaction spends between statements, so a delivery that calls a model inside its transaction still works.
 */
const APP_TIMEOUTS = { lock_timeout: 10_000, statement_timeout: 60_000 };

/** No pooled connection came free for a transaction within the pool's acquire time (AIV-P1-421). Names no value. */
export class PoolTimeoutError extends Error {
  override name = 'PoolTimeoutError';
  constructor(waitedMs: number) {
    super(`No database connection was free within ${waitedMs} ms`);
  }
}

/**
 * `db.transaction` that rejects with `PoolTimeoutError` when no connection is free within `ms`: postgres-js queues for
 * ever. A transaction that gets its connection after the caller gave up rolls back at once, so it runs nothing (it
 * still costs a BEGIN and ROLLBACK). The wait includes opening a cold connection, Entra token included.
 */
function acquiring(begin: Db['transaction'], ms: number): Db['transaction'] {
  return (work, config) =>
    new Promise((resolve, reject) => {
      let gaveUp = false;
      const timer = setTimeout(() => {
        gaveUp = true;
        reject(new PoolTimeoutError(ms));
      }, ms);
      begin(async (tx) => {
        clearTimeout(timer);
        if (gaveUp) throw new PoolTimeoutError(ms);
        return work(tx);
      }, config)
        .then(resolve, reject)
        .finally(() => clearTimeout(timer));
    });
}

/**
 * A transaction opened inside another of the same pool (a name looked up, the AI budget charged or a search run while a
 * request or a delivery holds its connection) runs on `side`. On the same pool, as many such calls as it has connections
 * would each hold one and wait for another for ever (AIV-P1-552).
 * shortcut: one level deep: a transaction opened inside a nested one waits on `side` for itself until the acquire timeout;
 * none does today. Pass it the open transaction if one ever must.
 */
function nestingOn(side: Db, begin: Db['transaction']): Db['transaction'] {
  const holding = new AsyncLocalStorage<true>();
  return (work, config) =>
    holding.getStore() ? side.transaction(work, config) : begin((tx) => holding.run(true, () => work(tx)), config);
}

/**
 * The most connections each app's pools open on the app login, all of them counted (AIV-P1-552). A deploy runs the old
 * and the new revision side by side, so 2 x (web 4 + 1 + 1 + worker 4 + 1) + 1 for an owner's one-off job = 23 must fit the
 * login's CONNECTION LIMIT, which infra/scripts/bootstrap-db.sh sets and checks with the same sum. `side` serves the AI
 * budget and transactions nested in one of `main`'s: short work that never waits for another connection. `probe` serves
 * the readiness probe and the session check. The sum holds once a process has one set (`shared` in `createDb`).
 */
export const POOLS = { web: { main: 4, side: 1, probe: 1 }, worker: { main: 4, side: 1 } } as const;

// Next's production build bundles this module several times (the proxy, the route handlers, the pages and their actions),
// each with its own module state, so the connections they share live on the process (AIV-P1-552).
type Client = ReturnType<typeof postgres>;
const onProcess = globalThis as unknown as Record<symbol, Map<string, Client> | undefined>;
const sharedClients = (onProcess[Symbol.for('credalent.db.clients')] ??= new Map());

// shortcut: $client (raw postgres-js) is not redacted; use it only for role setup and end(); add a lint restriction once app code needs raw SQL
/**
 * A Drizzle client over postgres-js. The caller owns the connection and closes it with `$client.end()`.
 * A URL without a password signs in with the managed identity's Entra token (Azure, ADR-008), always over verified
 * TLS because the token travels as the password. Without an identity endpoint the first connection fails clearly.
 * `timeouts: false` is for the migrator only: a migration may wait for its locks and run as long as it needs.
 * `acquireTimeoutMs` bounds a transaction's wait for a free connection; `idleInTransactionMs` has PostgreSQL end a
 * session whose transaction sits idle that long, and the pool opens a new one (AIV-P1-421). `side` is the pool for a
 * transaction opened inside one of this pool's (`nestingOn`). `shared` names the connections every copy of this module in
 * the process uses for this URL: each copy keeps its own Drizzle over them, so `instanceof DbQueryError` still holds.
 */
// shortcut: the acquire timeout covers transactions only; a query outside one still queues, so add it there too if
// app code ever reads outside `withWorkspace` under load.
export function createDb(
  url: string,
  options: {
    max?: number;
    clientId?: string;
    timeouts?: false;
    acquireTimeoutMs?: number;
    idleInTransactionMs?: number;
    side?: Db;
    shared?: string;
  } = {},
): Db {
  // `clientId` picks a second identity in one process (the worker's relay, AIV-P0-015); default AZURE_CLIENT_ID.
  const env = options.clientId ? { ...process.env, AZURE_CLIENT_ID: options.clientId } : process.env;
  const entra = new URL(url).password ? {} : { password: () => entraToken(env), ssl: 'verify-full' as const };
  const idle = options.idleInTransactionMs && { idle_in_transaction_session_timeout: options.idleInTransactionMs };
  const connection = options.timeouts === false ? {} : { connection: { ...APP_TIMEOUTS, ...idle } };
  // An idle connection closes after 30 s. postgres-js keeps one for ever by default, so a revision that no longer takes
  // traffic held its share of the app login's limit until it was torn down, and the new revision was refused it (53300).
  const key = options.shared && `${options.shared} ${url}`;
  const client =
    (key && sharedClients.get(key)) ||
    postgres(url, { max: options.max ?? 10, idle_timeout: 30, onnotice: () => {}, ...connection, ...entra });
  if (key) sharedClients.set(key, client);
  const db: Db = drizzle(client);
  if (options.acquireTimeoutMs) db.transaction = acquiring(db.transaction.bind(db), options.acquireTimeoutMs);
  if (options.side) db.transaction = nestingOn(options.side, db.transaction.bind(db));
  return db;
}

/** True when `select 1` answers within `timeoutMs`; never throws (readiness probes). */
export async function isReachable(db: Db, timeoutMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => (timer = setTimeout(resolve, timeoutMs, false)));
  try {
    return await Promise.race([db.execute(sql`select 1`).then(() => true), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
