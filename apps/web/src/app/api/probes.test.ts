import { beforeEach, describe, expect, it, vi } from 'vitest';

const isReachable = vi.fn<(db: unknown, timeoutMs: number) => Promise<boolean>>();
const createDb = vi.fn(() => ({}));
vi.mock('@credalent/db/client', () => ({ isReachable, createDb, POOLS: { web: {} } }));

beforeEach(() => {
  vi.stubEnv('APP_ENV', 'dev');
  vi.stubEnv('COMMIT_SHA', 'abc1234');
  vi.stubEnv('AUTH_URL', 'https://app.credalent.example');
  vi.stubEnv('DATABASE_URL', 'postgres://aivera_app@db.example:5432/aivera');
  isReachable.mockReset();
  // The readiness answer is cached for 5 s (maintenance.ts): each test starts cold.
  vi.resetModules();
});

describe('GET /api/health', () => {
  // SAFETY: mutation check: put the commit and environment back in the body -> this test failed
  it('returns 200 with the status only, without touching the database', async () => {
    const { GET } = await import('./health/route');
    const response = GET(new Request('http://x/api/health'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(createDb).not.toHaveBeenCalled();
    expect(isReachable).not.toHaveBeenCalled();
  });

  it('confirms a commit it is told and refuses another, without printing either', async () => {
    const { GET } = await import('./health/route');
    expect(GET(new Request('http://x/api/health?commit=abc1234')).status).toBe(200);
    const other = GET(new Request('http://x/api/health?commit=zzz'));
    expect(other.status).toBe(409);
    expect(JSON.stringify(await other.json())).not.toMatch(/abc1234/);
  });
});

describe('GET /api/ready', () => {
  it('returns 503 with the status only when the database does not answer within 2 seconds', async () => {
    isReachable.mockResolvedValue(false);
    const { GET } = await import('./ready/route');
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'unavailable' });
    expect(isReachable).toHaveBeenCalledWith(expect.anything(), 2000);
  });

  it('returns 200 when the database answers', async () => {
    isReachable.mockResolvedValue(true);
    const { GET } = await import('./ready/route');
    expect((await GET()).status).toBe(200);
  });
});
