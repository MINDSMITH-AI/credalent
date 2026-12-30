import { beforeEach, describe, expect, it, vi } from 'vitest';
import { portalAllowed } from './limit.ts';
import { loadPortal } from './loadPortal.ts';

// AIV-P1-777: a save renders the emailed-link page again, so page views have a budget of their own, or a save could be
// answered "Too many tries" and drop the form. Addresses are documentation ones (RFC 5737).
const address = vi.hoisted(() => ({ value: '' }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': address.value }) }));
vi.mock('@/server/evidence', () => ({ getEvidence: vi.fn() }));
vi.mock('@/server/workspace', () => ({ getWorkspaces: vi.fn(), inActiveWorkspace: vi.fn() }));
vi.mock('@/server/portal', () => ({
  getPortal: () => ({ openPortal: async () => ({}), readAsLink: async () => null }),
}));

const TOKEN = 'synthetic_portal_token_for_tests_only_00000';
const open = async () => (await loadPortal(TOKEN)).status;

describe('the portal’s limits', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }));

  // SAFETY: mutation check: loadPortal asked portalAllowed again -> this test failed
  it('saves and upload steps that spent their minute still leave the page to open', async () => {
    address.value = '192.0.2.1';
    for (let n = 0; n < 60; n++) expect(await portalAllowed()).toBe(true);
    expect(await portalAllowed()).toBe(false);
    expect(await open()).toBe('open');
  });

  // SAFETY: mutation check: made the page limiter always allow -> this test failed
  it('refuses the 61st page view of a minute from one address, and no other address', async () => {
    address.value = '192.0.2.2';
    for (let n = 0; n < 60; n++) expect(await open()).toBe('open');
    expect(await open()).toBe('limited');
    address.value = '192.0.2.3';
    expect(await open()).toBe('open');
  });
});
