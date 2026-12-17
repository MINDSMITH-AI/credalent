import tokens from '@credalent/tokens/tokens.json' with { type: 'json' };
import { beforeEach, describe, expect, it, vi } from 'vitest';

const isReachable = vi.fn<(db: unknown, timeoutMs: number) => Promise<boolean>>();
vi.mock('@credalent/db/client', () => ({ isReachable, createDb: () => ({}), POOLS: { web: {} } }));

const load = async (maintenance?: string) => {
  vi.resetModules();
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('DATABASE_URL', 'postgres://aivera_app@localhost:5440/aivera');
  vi.stubEnv('MAINTENANCE', maintenance);
  vi.stubEnv('STATUS_URL', 'https://status.credalent.example');
  return import('./maintenance');
};

beforeEach(() => isReachable.mockReset());

describe('siteUnavailable', () => {
  it('is up while the database answers, down when it does not, and asks once per window', async () => {
    isReachable.mockResolvedValue(true);
    const m = await load();
    expect(await m.siteUnavailable(1_000)).toBe(false);
    isReachable.mockResolvedValue(false);
    expect(await m.siteUnavailable(2_000)).toBe(false);
    expect(isReachable).toHaveBeenCalledTimes(1);
    expect(await m.siteUnavailable(7_000)).toBe(true);
  });

  // SAFETY: mutation check: ignored MAINTENANCE -> this test failed (pages stayed up with the switch on)
  it('is down while the maintenance switch is on, without asking the database', async () => {
    const m = await load('on');
    expect(await m.siteUnavailable()).toBe(true);
    expect(isReachable).not.toHaveBeenCalled();
  });
});

describe('unavailableResponse', () => {
  it('is a branded 503 page with Retry-After, noindex and the status link', async () => {
    const m = await load();
    const response = await m.unavailableResponse('/jobs');
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('30');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    const html = await response.text();
    expect(html).toContain('We are back shortly');
    expect(html).toContain('href="https://status.credalent.example"');
    expect(html).toContain('Try again');
    expect(html).toContain('<svg');
    // AIV-P1-530: the cobalt tile with the mint tick, never the old yellow one.
    expect(html).toContain(`fill="${tokens.color.light.brand}"`);
    expect(html).toContain(`stroke="${tokens.color.light['brand-mint']}"`);
    expect(html).not.toContain('FFE873');
    expect(html).toContain('name="robots" content="noindex"');
  });

  it('is JSON for the API', async () => {
    const m = await load();
    const response = await m.unavailableResponse('/api/mcp');
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'unavailable' });
  });
});
