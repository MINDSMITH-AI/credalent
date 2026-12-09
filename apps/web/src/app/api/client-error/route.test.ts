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
    expect(
      (await post(JSON.stringify({ digest: 'a1b2c3', surface: 'candidate', route: '/candidates/me' }), '203.0.113.1'))
        .status,
    ).toBe(204);
    expect(error).toHaveBeenCalledWith(
      {
        area: 'browser',
        'credalent.error.digest': 'a1b2c3',
        'credalent.error.surface': 'candidate',
        'credalent.error.route': '/candidates/me',
        'credalent.error.build': 'abc1234',
      },
      'browser render error',
    );
    error.mockClear();
    const body = JSON.stringify({
      digest: 'a1b2c3',
      surface: 'candidate',
      route: '/candidates/me',
      message: 'Hana Candidate hana@example.com',
    });
    expect((await post(body, '203.0.113.2')).status).toBe(400);
    expect((await post('not json', '203.0.113.2')).status).toBe(400);
    expect((await post('x'.repeat(300), '203.0.113.2')).status).toBe(413);
    expect(error).not.toHaveBeenCalled();
  });

  it('refuses a caller that reports too often', async () => {
    const ok = JSON.stringify({ surface: 'site', route: '/' });
    const statuses = [];
    for (let i = 0; i < 22; i++) statuses.push((await post(ok, '203.0.113.9')).status);
    expect(statuses.at(-1)).toBe(429);
    expect(statuses[0]).toBe(204);
  });

  // SAFETY: mutation check: read the whole body with request.text() and compared text.length -> the chunked and multi-byte tests failed
  it('refuses an oversize body by declared length, by streamed bytes and by multi-byte size, and reads none of it', async () => {
    const { POST } = await import('./route');
    const headers = { 'x-forwarded-for': '203.0.113.20' };
    const declared = await POST(
      new Request('http://x/api/client-error', {
        method: 'POST',
        body: '{}',
        headers: { ...headers, 'content-length': '5000' },
      }),
    );
    expect(declared.status).toBe(413);
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(100).fill(120));
        if (pulled > 50) controller.close();
      },
    });
    const chunked = await POST(
      new Request('http://x/api/client-error', {
        method: 'POST',
        body: stream,
        headers,
        duplex: 'half',
      } as RequestInit),
    );
    expect(chunked.status).toBe(413);
    expect(pulled).toBeLessThan(10);
    // 130 characters of two bytes each: under the cap as characters, over it as bytes.
    expect((await post('é'.repeat(130), '203.0.113.21')).status).toBe(413);
    expect((await post(JSON.stringify({ surface: 'site', route: '/' }), '203.0.113.22')).status).toBe(204);
  });
});
