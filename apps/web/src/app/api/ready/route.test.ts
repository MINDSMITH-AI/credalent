import { describe, expect, it, vi } from 'vitest';
import { GET } from './route';

// AIV-P1-421: readiness runs on the probe's own connection, so a saturated main pool keeps the app in rotation. The
// pools themselves are proven on PostgreSQL in tests/integration/src/web-pools.test.ts.
const pools = vi.hoisted(() => ({ main: { pool: 'main' }, probe: { pool: 'probe' } }));
const probes = vi.hoisted(() => ({ count: 0 }));
vi.mock('../../../server/db', () => ({ getDb: () => pools.main, getProbeDb: () => pools.probe }));
// Only the probe's pool answers: the main one is saturated.
vi.mock('@credalent/db/client', () => ({
  isReachable: async (db: unknown) => {
    probes.count += 1;
    return db === pools.probe;
  },
}));

describe('/api/ready', () => {
  // SAFETY: mutation check: probed getDb() again -> this test failed (503)
  it('answers 200 from its own pool while the main pool is saturated', async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  // AIV-P1-402: a flood costs one query per window.
  // SAFETY: mutation check: the probe's 5 s cache removed -> this test failed
  it('answers 200 calls within 5 seconds with one query', async () => {
    await GET();
    const before = probes.count;
    await Promise.all(Array.from({ length: 200 }, () => GET()));
    expect(probes.count - before).toBe(0);
  });
});
