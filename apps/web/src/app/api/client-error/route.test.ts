import { beforeEach, describe, expect, it, vi } from 'vitest';

const error = vi.hoisted(() => vi.fn());
vi.mock('@credalent/observability', () => ({ log: { error } }));

beforeEach(() => {
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('DATABASE_URL', 'postgres://aivera_app@localhost:5440/aivera');
  vi.stubEnv('COMMIT_SHA', 'abc1234');
  error.mockReset();
});

const post = async (body: string, address = '203.0.113.7') => {
  const { POST } = await import('./route');
  return POST(
    new Request('http://x/api/client-error', { method: 'POST', body, headers: { 'x-forwarded-for': address } }),
  );
};

describe('POST /api/client-error', () => {
  // SAFETY: mutation check: logged the parsed report object next to the build -> this test failed (extra key in the line)
  it('logs only the digest, surface and build, and refuses a report with a message or url', async () => {
    expect((await post(JSON.stringify({ digest: 'a1b2c3', surface: 'candidate' }), '203.0.113.1')).status).toBe(204);
    expect(error).toHaveBeenCalledWith(
      {
        area: 'browser',
        'credalent.error.digest': 'a1b2c3',
        'credalent.error.surface': 'candidate',
        'credalent.error.build': 'abc1234',
      },
      'browser render error',
    );
    error.mockClear();
    const body = JSON.stringify({ digest: 'a1b2c3', surface: 'candidate', message: 'Hana Candidate hana@example.com' });
    expect((await post(body, '203.0.113.2')).status).toBe(400);
    expect((await post('not json', '203.0.113.2')).status).toBe(400);
    expect((await post('x'.repeat(300), '203.0.113.2')).status).toBe(413);
    expect(error).not.toHaveBeenCalled();
  });

  it('refuses a caller that reports too often', async () => {
    const ok = JSON.stringify({ surface: 'site' });
    const statuses = [];
    for (let i = 0; i < 22; i++) statuses.push((await post(ok, '203.0.113.9')).status);
    expect(statuses.at(-1)).toBe(429);
    expect(statuses[0]).toBe(204);
  });
});
