import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const down = vi.hoisted(() => vi.fn());
const unavailable = vi.hoisted(() => vi.fn());
const countVisit = vi.hoisted(() => vi.fn());
vi.mock('@/server/visits', () => ({ countVisit }));
vi.mock('@/server/maintenance', () => ({ siteUnavailable: down, unavailableResponse: unavailable }));
vi.mock('@/server/auth', () => ({ authConfigured: () => false, sessionProxy: vi.fn() }));
vi.mock('@/server/candidateAuth', () => ({ candidateAuthConfigured: () => false, candidateSessionProxy: vi.fn() }));
vi.mock('@/server/flags', () => ({ pilotMode: () => false }));

import { config, proxy } from './proxy.ts';

const run = (path: string) => proxy(new NextRequest(`http://x${path}`), {} as never);
const matched = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

beforeEach(() => {
  down.mockReset().mockResolvedValue(false);
  unavailable.mockReset().mockImplementation(async () => new Response('down', { status: 503 }));
});

describe('proxy matcher', () => {
  // SAFETY: mutation check: matcher set to ['/nowhere'] (no page reaches the proxy) -> this test failed
  it('skips the probes, Next assets and brand files, and only those exact paths', () => {
    for (const path of [
      '/api/health',
      '/api/ready',
      '/api/health/',
      '/_next/static/a.js',
      '/brand/x.png',
      '/icon.png',
      '/favicon.ico',
      // AIV-P2-172: the inbound API reads its own upload.
      '/api/v1/jobs/1/applications',
    ])
      expect(matched(path), path).toBe(false);
    for (const path of [
      '/',
      '/app',
      '/api/healthcheck',
      '/api/readyx',
      '/api/health-secret',
      '/api/v1x',
      '/icon.png.bak',
      '/favicon.icon',
    ])
      expect(matched(path), path).toBe(true);
  });
});

describe('proxy', () => {
  it('lets a public page through unchanged and counts it after the response (AIV-P2-224)', async () => {
    const counted = Promise.resolve();
    countVisit.mockReturnValueOnce(counted);
    const waitUntil = vi.fn();
    const response = await proxy(new NextRequest('http://x/'), { waitUntil } as never);
    expect(waitUntil).toHaveBeenCalledExactlyOnceWith(counted);
    expect([...response.headers.keys()]).toEqual(['x-middleware-next']);
  });

  // SAFETY: mutation check: removed the siteUnavailable check -> both 503 tests failed
  it('answers the 503 before the sign-in redirect when the site is down', async () => {
    down.mockResolvedValue(true);
    const response = await run('/app');
    expect(response.status).toBe(503);
    expect(unavailable).toHaveBeenCalledWith('/app');
  });

  it('gives the home page the real branded 503 with Retry-After and noindex when the database is unreachable', async () => {
    vi.resetModules();
    vi.doUnmock('@/server/maintenance');
    vi.doMock('@credalent/db/client', () => ({ isReachable: async () => false }));
    vi.doMock('@/server/db', () => ({ getProbeDb: () => ({}) }));
    vi.doMock('@/server/env', () => ({ env: () => ({ MAINTENANCE: 'off', STATUS_URL: '' }) }));
    vi.doMock('server-only', () => ({}));
    const real = await import('./proxy.ts');
    const response = await real.proxy(new NextRequest('http://x/'), {} as never);
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('30');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
  });

  it('sends a signed-out confirm link to sign-in with the opaque path alone (AIV-P1-548)', async () => {
    const response = await run('/app/connector/confirm/0190d4a2-0000-7000-a000-000000000001');
    const to = new URL(response.headers.get('location') ?? '');
    expect(to.pathname + to.search).toBe(
      '/sign-in?next=%2Fapp%2Fconnector%2Fconfirm%2F0190d4a2-0000-7000-a000-000000000001',
    );
  });

  // SAFETY: mutation check: the unconfigured branch returned NextResponse.next() -> this test failed
  it('sends My applications to candidate sign-in when candidate sign-in is not set up (fails closed)', async () => {
    const response = await run('/candidates/me/cv/some-job');
    expect(response.status).toBe(307);
    const to = new URL(response.headers.get('location') ?? '');
    expect(to.pathname + to.search).toBe('/candidates/sign-in?next=%2Fcandidates%2Fme%2Fcv%2Fsome-job');
  });

  it('leaves the existing behaviour alone when all is well', async () => {
    const signedOut = await run('/app/jobs');
    expect(signedOut.status).toBe(307);
    expect(new URL(signedOut.headers.get('location') ?? '').pathname).toMatch(/sign-in|signin/);
    expect(unavailable).not.toHaveBeenCalled();
    expect((await run('/')).headers.get('x-middleware-next')).toBe('1');
    expect(NextResponse.next().headers.get('x-middleware-next')).toBe('1');
  });
});
