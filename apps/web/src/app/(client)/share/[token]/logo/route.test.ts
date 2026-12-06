import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P1-291: a shared link's logo route. The live-link check (peekShare) is proven against PostgreSQL in
// tests/integration/src/client-share.test.ts; here the share, the database and the clean file are stubbed.
const TOKEN = 'A'.repeat(43);
const LOGO = '0190d4a2-0000-7000-8000-000000001291';
const W2 = '0190d4a2-0000-7000-8000-000000000002';
let peeked: { workspaceId: string; view: Record<string, unknown> } | null;
let reader: ((tx: unknown, workspaceId: string, fileId: string) => Promise<unknown>) | null;
const scopedTo = vi.fn();
vi.mock('@/server/decisions', () => ({ getClientShares: () => ({ peekShare: async () => peeked }) }));
vi.mock('@/server/files', () => ({ getCleanFileReader: () => reader }));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
vi.mock('@credalent/db/with-workspace', () => ({
  withWorkspace: async (_db: unknown, workspaceId: string, work: (tx: unknown) => Promise<unknown>) => {
    scopedTo(workspaceId);
    return work({ tx: workspaceId });
  },
}));

const svg = { purpose: 'workspace_logo', contentType: 'image/svg+xml', data: Buffer.from('<svg viewBox="0 0 1 1"/>') };
let address = 0;
// Each call from its own address, so the rate limit stays out of the way except where it is the subject.
const get = async (from = `198.51.100.${++address}`) =>
  (await import('./route')).GET(
    new Request(`http://localhost/share/${TOKEN}/logo`, { headers: { 'x-forwarded-for': from } }),
    {
      params: Promise.resolve({ token: TOKEN }),
    },
  );

beforeEach(() => {
  peeked = { workspaceId: W2, view: { logoFileId: LOGO } };
  reader = vi.fn(async () => svg);
  scopedTo.mockClear();
});

describe('GET /share/[token]/logo (AIV-P1-291)', () => {
  // SAFETY: mutation check: scoped the read to another workspace than the link's -> this test failed
  it("serves the logo stored with the live link, from the link's own workspace, sandboxed", async () => {
    const answer = await get();
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-security-policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await answer.text()).toBe('<svg viewBox="0 0 1 1"/>');
    expect(scopedTo).toHaveBeenCalledWith(W2);
    expect(reader).toHaveBeenCalledWith({ tx: W2 }, W2, LOGO);
  });

  // SAFETY: mutation check: dropped `file.purpose !== 'workspace_logo'` -> this test failed (200 with the CV's bytes)
  it("is 404 for a clean file of another purpose: a link never opens a candidate's file", async () => {
    reader = vi.fn(async () => ({ purpose: 'cv', contentType: 'application/pdf', data: Buffer.from('%PDF') }));
    expect((await get()).status).toBe(404);
  });

  // SAFETY: mutation check: dropped the uuid check on the stored logoFileId -> this test failed (200 for 'not-an-id')
  it('is 404 for a dead link, a link with no logo, a malformed id, a file not clean, or no storage', async () => {
    peeked = null;
    expect((await get()).status).toBe(404);
    peeked = { workspaceId: W2, view: {} };
    expect((await get()).status).toBe(404);
    peeked = { workspaceId: W2, view: { logoFileId: 'not-an-id' } };
    expect((await get()).status).toBe(404);
    peeked = { workspaceId: W2, view: { logoFileId: LOGO } };
    reader = vi.fn(async () => 'pending');
    expect((await get()).status).toBe(404);
    reader = null;
    expect((await get()).status).toBe(404);
  });

  it('is 429 past 60 requests a minute from one address', async () => {
    const statuses = [];
    for (let i = 0; i < 61; i++) statuses.push((await get('203.0.113.9')).status);
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses[60]).toBe(429);
  });
});
