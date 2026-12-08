import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-079: the upload page's logo route. Which links open (live, sent, expired, unknown) is proven against
// PostgreSQL in tests/integration/src/evidence-portal.test.ts; here the link's scope, the branding and the file are stubbed.
const TOKEN = 'A'.repeat(43);
const LOGO = '0190d4a2-0000-7000-8000-000000002079';
const W2 = '0190d4a2-0000-7000-8000-000000000002';
let live: boolean;
let allowed: boolean;
let logoFileId: string | null;
let reader: ((tx: unknown, workspaceId: string, fileId: string) => Promise<unknown>) | null;
const scopedWith = vi.fn();
vi.mock('@/server/portal', () => ({
  getPortal: () => ({
    readAsLink: async (token: string, work: (scope: { tx: unknown; workspaceId: string }) => Promise<unknown>) => {
      scopedWith(token);
      return live ? { value: await work({ tx: { tx: W2 }, workspaceId: W2 }) } : null;
    },
  }),
}));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ getBranding: async () => ({ name: 'Gulf Talent Partners', accent: 'teal', logoFileId }) }),
}));
vi.mock('@/server/files', () => ({ getCleanFileReader: () => reader }));
vi.mock('@/features/evidence-portal/services/limit.ts', () => ({ portalAllowed: async () => allowed }));

const svg = { purpose: 'workspace_logo', contentType: 'image/svg+xml', data: Buffer.from('<svg viewBox="0 0 1 1"/>') };
const get = async (token = TOKEN) =>
  (await import('./route')).GET(new Request(`http://localhost/r/${token}/logo`), {
    params: Promise.resolve({ token }),
  });

beforeEach(() => {
  live = true;
  allowed = true;
  logoFileId = LOGO;
  reader = vi.fn(async () => svg);
  scopedWith.mockClear();
});

describe('GET /r/[token]/logo (AIV-P2-079)', () => {
  // SAFETY: mutation check: read the logo in a workspace other than the link's scope -> this test failed
  it("serves the logo of the link's own workspace, read in the link's scope, sandboxed and never kept stale", async () => {
    const answer = await get();
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-security-policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
    expect(answer.headers.get('cache-control')).toBe('private, no-cache');
    expect(await answer.text()).toBe('<svg viewBox="0 0 1 1"/>');
    expect(scopedWith).toHaveBeenCalledWith(TOKEN);
    expect(reader).toHaveBeenCalledWith({ tx: W2 }, W2, LOGO);
  });

  // SAFETY: mutation check: dropped `file.value.purpose !== 'workspace_logo'` -> this test failed (200 with the CV)
  it("is 404 for a clean file of another purpose: a link never opens a candidate's file", async () => {
    reader = vi.fn(async () => ({ purpose: 'cv', contentType: 'application/pdf', data: Buffer.from('%PDF') }));
    expect((await get()).status).toBe(404);
  });

  it('is 404 for a dead link, a malformed token, a workspace with no logo, a file not clean, or no storage', async () => {
    live = false;
    expect((await get()).status).toBe(404);
    live = true;
    expect((await get('not-a-token')).status).toBe(404);
    expect(scopedWith).toHaveBeenCalledTimes(1);
    logoFileId = null;
    expect((await get()).status).toBe(404);
    logoFileId = LOGO;
    reader = vi.fn(async () => 'pending');
    expect((await get()).status).toBe(404);
    reader = null;
    expect((await get()).status).toBe(404);
  });

  it("is 429 once the address spent the page's budget", async () => {
    allowed = false;
    expect((await get()).status).toBe(429);
  });
});
