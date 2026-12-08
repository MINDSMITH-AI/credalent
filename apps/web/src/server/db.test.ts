import { afterAll, describe, expect, it, vi } from 'vitest';
import { getBudgetDb, getDb, getProbeDb } from './db';

// AIV-P1-421: the app's three pools. Nothing connects here: postgres-js opens a connection on the first query.
vi.mock('./env', () => ({
  env: () => ({ DATABASE_URL: 'postgres://aivera_app:local_dev_only@localhost:5432/aivera' }),
}));

afterAll(async () => Promise.all([getDb(), getBudgetDb(), getProbeDb()].map((db) => db.$client.end())));

describe('the web pools (AIV-P1-421)', () => {
  // SAFETY: mutation check: dropped idleInTransactionMs from getDb -> this test failed
  it('the main pool has PostgreSQL end a transaction left idle past the 240 s ingress timeout', () => {
    expect(getDb().$client.options.connection).toMatchObject({ idle_in_transaction_session_timeout: 240_000 });
  });

  it('the budget store and the readiness probe each have a small pool of their own', () => {
    expect(new Set([getDb(), getBudgetDb(), getProbeDb()]).size).toBe(3);
    expect([getBudgetDb().$client.options.max, getProbeDb().$client.options.max]).toEqual([2, 1]);
  });

  // SAFETY: mutation check: dropped acquireTimeoutMs from getDb -> this test failed
  it('a transaction on the main and budget pools waits for a connection only up to the acquire time', () => {
    // `acquiring` replaces the instance's own `transaction`; a pool without one keeps drizzle's prototype method.
    expect([getDb(), getBudgetDb(), getProbeDb()].map((db) => Object.hasOwn(db, 'transaction'))).toEqual([
      true,
      true,
      false,
    ]);
  });
});
