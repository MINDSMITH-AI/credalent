import { afterEach, describe, expect, it, vi } from 'vitest';
import { addressOf, fromEdge } from './client.ts';
import { windowLimiter } from './rateLimit.ts';

vi.mock('server-only', () => ({}));
afterEach(() => vi.unstubAllEnvs());

const from = (forwarded?: string) => new Headers(forwarded ? { 'x-forwarded-for': forwarded } : {});

describe('addressOf (AIV-P1-402)', () => {
  it.each([
    ['0', '198.51.100.7, 203.0.113.9', '203.0.113.9'],
    ['1', '198.51.100.7, 203.0.113.9', '198.51.100.7'],
    ['2', '198.51.100.7, 203.0.113.9, 192.0.2.1', '198.51.100.7'],
    ['1', '203.0.113.9', 'unknown'],
  ])('with %s trusted hops reads "%s" as %s', (hops, forwarded, address) => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', hops);
    expect(addressOf(from(forwarded))).toBe(address);
  });

  // SAFETY: mutation check: hop count ignored in addressOf (leftmost header used) -> this test failed
  it('ignores what the client wrote before the real address', () => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', '1');
    // The client sends "1.2.3.4"; Front Door appends the client's address, the ingress Front Door's.
    expect(addressOf(from('1.2.3.4, 198.51.100.7, 203.0.113.9'))).toBe('198.51.100.7');
  });

  it('gives two clients behind the edge their own budgets', () => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', '1');
    const allow = windowLimiter(1, 60_000);
    const edge = '203.0.113.9';
    expect(allow(addressOf(from(`198.51.100.7, ${edge}`)), 0)).toBe(true);
    expect(allow(addressOf(from(`198.51.100.7, ${edge}`)), 1)).toBe(false);
    expect(allow(addressOf(from(`198.51.100.8, ${edge}`)), 2)).toBe(true);
  });
});

describe('fromEdge (AIV-P1-402)', () => {
  it('lets every request through where there is no Front Door', () => {
    expect(fromEdge(from())).toBe(true);
  });

  // SAFETY: mutation check: fromEdge always true -> this test and the proxy's 403 test failed
  it('refuses a request without our Front Door id', () => {
    vi.stubEnv('FRONT_DOOR_ID', 'ours');
    expect(fromEdge(new Headers())).toBe(false);
    expect(fromEdge(new Headers({ 'x-azure-fdid': 'theirs' }))).toBe(false);
    expect(fromEdge(new Headers({ 'x-azure-fdid': 'ours' }))).toBe(true);
  });
});
