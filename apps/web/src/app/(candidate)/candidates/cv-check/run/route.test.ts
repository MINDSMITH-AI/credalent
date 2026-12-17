import { beforeEach, describe, expect, it, vi } from 'vitest';

const warn = vi.fn();
vi.mock('@credalent/observability', () => ({ log: { warn, info: warn, error: warn, debug: warn } }));
// Pilot mode's 404 is proven in pilot-mode.pilot.spec.ts (AIV-P2-094).
vi.mock('@/server/flags', () => ({ candidateSite: () => undefined }));
const checkCvFile = vi.fn<(bytes: Uint8Array) => Promise<unknown>>();
vi.mock('@credalent/candidate-accounts/composition', () => ({ checkCvFile }));

const CV = 'sara@example.com Cut cost per request by 40%';

const post = async (body: BodyInit, address: string) => {
  const { POST } = await import('./route.ts');
  return POST(
    new Request('https://credalent.example/candidates/cv-check/run', {
      method: 'POST',
      body,
      headers: { 'x-forwarded-for': address },
    }),
  );
};

describe('POST /candidates/cv-check/run (AIV-P3-010)', () => {
  beforeEach(() => vi.clearAllMocks());

  // SAFETY: mutation check: logged error.message instead of error.name -> this test failed
  it('logs the error type only and answers with no text from the file', async () => {
    checkCvFile.mockRejectedValue(new Error(CV));
    const response = await post(CV, '203.0.113.1');
    expect(response.status).toBe(422);
    expect(await response.text()).toBe('{"error":"unreadable"}');
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/sara@example\.com|Cut cost/);
  });

  // SAFETY: mutation check: removed the size check from capped() -> this test failed
  it('refuses a file over 10 MB without reading it as a CV', async () => {
    const response = await post(new Uint8Array(10 * 1024 * 1024 + 1), '203.0.113.2');
    expect(response.status).toBe(413);
    expect(checkCvFile).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `reading >= MAX_AT_ONCE` -> this test failed
  it('reads two files at once at most', async () => {
    const { promise: held, resolve: release } = Promise.withResolvers<unknown>();
    checkCvFile.mockReturnValue(held);
    const first = post('x', '203.0.113.5');
    const second = post('x', '203.0.113.6');
    await vi.waitFor(() => expect(checkCvFile).toHaveBeenCalledTimes(2));
    expect((await post('x', '203.0.113.7')).status).toBe(429);
    release({ checks: [], rows: [], passed: 0 });
    expect([(await first).status, (await second).status]).toEqual([200, 200]);
  });

  // SAFETY: mutation check: removed the rate limit -> this test failed
  it('allows each address ten checks a minute', async () => {
    checkCvFile.mockResolvedValue({ checks: [], rows: [], passed: 0 });
    for (let i = 0; i < 10; i += 1) expect((await post('x', '203.0.113.3')).status).toBe(200);
    expect((await post('x', '203.0.113.3')).status).toBe(429);
    expect((await post('x', '203.0.113.4')).status).toBe(200);
  });
});
