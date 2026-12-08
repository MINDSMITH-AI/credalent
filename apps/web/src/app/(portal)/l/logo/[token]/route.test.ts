import { createLogoLinks } from '@credalent/notifications/composition';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-078: the email logo route. The token is signed for real (the notifications module's signer); the database
// and the clean file are stubbed, and row-level security on the files is proven in tests/integration.
const KEY = Buffer.from('test-only-not-a-secret-32-bytes!').toString('base64');
const links = createLogoLinks(KEY);
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const LOGO = '0190d4a2-0000-7000-8000-000000002078';
let reader: ((tx: unknown, workspaceId: string, fileId: string) => Promise<unknown>) | null;
const scopedTo = vi.fn();
vi.mock('@/server/notifications', () => ({ getLogoLinks: () => links }));
vi.mock('@/server/files', () => ({ getCleanFileReader: () => reader }));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
vi.mock('@credalent/db/with-workspace', () => ({
  withWorkspace: async (_db: unknown, workspaceId: string, work: (tx: unknown) => Promise<unknown>) => {
    scopedTo(workspaceId);
    return work({ tx: workspaceId });
  },
}));

const png = { purpose: 'workspace_logo', contentType: 'image/png', data: Buffer.from('PNG') };
let address = 0;
const get = async (token = links.token(W1, LOGO), from = `198.51.100.${++address}`) =>
  (await import('./route')).GET(
    new Request(`http://localhost/l/logo/${token}`, { headers: { 'x-forwarded-for': from } }),
    {
      params: Promise.resolve({ token }),
    },
  );

beforeEach(() => {
  reader = vi.fn(async () => png);
  scopedTo.mockClear();
});

describe('GET /l/logo/[token] (AIV-P2-078)', () => {
  // SAFETY: mutation check: scoped the read to the file id instead of the signed workspace -> this test failed
  it('serves the logo the token was signed for, read in its own workspace, sandboxed, without a session', async () => {
    const answer = await get();
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-type')).toBe('image/png');
    expect(answer.headers.get('content-security-policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    expect(await answer.text()).toBe('PNG');
    expect(scopedTo).toHaveBeenCalledWith(W1);
    expect(reader).toHaveBeenCalledWith({ tx: W1 }, W1, LOGO);
  });

  // SAFETY: mutation check: dropped the token's verification (decoded the ids unsigned) -> this test failed (200)
  it('is 404 for a token changed or signed with another key, so no other file id can be asked for', async () => {
    const token = links.token(W1, LOGO);
    expect((await get(`${token.slice(0, 10)}${token[10] === 'A' ? 'B' : 'A'}${token.slice(11)}`)).status).toBe(404);
    const other = createLogoLinks(Buffer.from('another-test-only-key-32-bytes!!').toString('base64'));
    expect((await get(other.token(W1, LOGO))).status).toBe(404);
    expect((await get('not-a-token')).status).toBe(404);
    expect(reader).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped `file.purpose !== 'workspace_logo'` -> this test failed (200 with the CV's bytes)
  it("is 404 for a clean file of another purpose, a file not clean, or no storage: never a candidate's file", async () => {
    reader = vi.fn(async () => ({ purpose: 'cv', contentType: 'application/pdf', data: Buffer.from('%PDF') }));
    expect((await get()).status).toBe(404);
    reader = vi.fn(async () => 'rejected');
    expect((await get()).status).toBe(404);
    reader = null;
    expect((await get()).status).toBe(404);
  });

  it('is 429 past 60 requests a minute from one address', async () => {
    const statuses = [];
    for (let i = 0; i < 61; i++) statuses.push((await get(undefined, '203.0.113.9')).status);
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses[60]).toBe(429);
  });
});
