import { afterAll, describe, expect, it, vi } from 'vitest';
import { POOLS } from '@credalent/db/client';
import { getDb, getProbeDb, getSideDb } from './db';

// AIV-P1-421: the app's three pools. Nothing connects here: postgres-js opens a connection on the first query.
vi.mock('./env', () => ({
  env: () => ({ DATABASE_URL: 'postgres://aivera_app:local_dev_only@localhost:5432/aivera' }),
}));

afterAll(async () => Promise.all([getDb(), getSideDb(), getProbeDb()].map((db) => db.$client.end())));

describe('the web pools (AIV-P1-421)', () => {
  // SAFETY: mutation check: dropped idleInTransactionMs from getDb -> this test failed
  it('the main pool has PostgreSQL end a transaction left idle past the 240 s ingress timeout', () => {
    expect(getDb().$client.options.connection).toMatchObject({ idle_in_transaction_session_timeout: 240_000 });
  });

  it('the budget store and the readiness probe each have a small pool of their own, sized by POOLS (AIV-P1-552)', () => {
    expect(new Set([getDb(), getSideDb(), getProbeDb()]).size).toBe(3);
    const { main, side, probe } = POOLS.web;
    expect([getDb(), getSideDb(), getProbeDb()].map((db) => db.$client.options.max)).toEqual([main, side, probe]);
  });

  // SAFETY: mutation check: dropped acquireTimeoutMs from getDb -> this test failed
  it('a transaction on the main and side pools waits for a connection only up to the acquire time', () => {
    // `acquiring` replaces the instance's own `transaction`; a pool without one keeps drizzle's prototype method.
    expect([getDb(), getSideDb(), getProbeDb()].map((db) => Object.hasOwn(db, 'transaction'))).toEqual([
      true,
      true,
      false,
    ]);
  });
});
