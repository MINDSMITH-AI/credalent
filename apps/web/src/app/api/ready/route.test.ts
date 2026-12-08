import { describe, expect, it, vi } from 'vitest';
import { GET } from './route';

// AIV-P1-421: readiness runs on the probe's own connection, so a saturated main pool keeps the app in rotation. The
// pools themselves are proven on PostgreSQL in tests/integration/src/web-pools.test.ts.
const pools = vi.hoisted(() => ({ main: { pool: 'main' }, probe: { pool: 'probe' } }));
vi.mock('../../../server/db', () => ({ getDb: () => pools.main, getProbeDb: () => pools.probe }));
// Only the probe's pool answers: the main one is saturated.
vi.mock('@credalent/db/client', () => ({ isReachable: async (db: unknown) => db === pools.probe }));

describe('/api/ready', () => {
  // SAFETY: mutation check: probed getDb() again -> this test failed (503)
  it('answers 200 from its own pool while the main pool is saturated', async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});
