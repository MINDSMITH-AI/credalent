import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P1-551: the shared link's page reads the agency's brand colour live, in the link's own workspace only. The link
// check (openShare, peekShare) is proven against PostgreSQL in tests/integration/src/client-share.test.ts; here the
// shares, the database and the branding read are stubbed.
const TOKEN = 'A'.repeat(43);
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const W2 = '0190d4a2-0000-7000-8000-000000000002';
const COLOURS: Record<string, string | null> = { [W1]: '#7A2A5E', [W2]: '#FFDA33' };
const VIEW = {
  workspace: 'Gulf Talent Partners',
  preparedAt: '2026-12-05T07:20:00.000Z',
  counts: { asOf: '2026-12-05T07:20:00.000Z' },
  decided: null,
  members: [] as object[],
};
const linkedWorkspaceHas = vi.fn(async (..._args: unknown[]) => true);
let peeked: { workspaceId: string } | null;
const scopedTo = vi.fn();
const openShare = vi.fn(async () => ({
  status: 'open',
  view: VIEW,
  sharedAt: new Date(),
  expiresAt: new Date(),
  respondedAt: null,
  responses: [],
  decided: false,
}));
const getBranding = vi.fn(async ({ tx, workspaceId }: { tx: { scope: string }; workspaceId: string }) => {
  // Row-level security: a transaction scoped to one workspace reads only that workspace's row.
  if (tx.scope !== workspaceId) throw new Error('read outside the transaction’s workspace');
  return { name: 'x', accent: 'ink', logoFileId: null, brandColor: COLOURS[workspaceId] ?? null };
});
// The plan has every feature here; the guards have their own tests (server/features.test.ts).
vi.mock('@/server/features', () => ({
  featureLock: async () => null,
  featureState: async () => ({ lock: null }),
  linkedWorkspaceHas: (...args: unknown[]) => linkedWorkspaceHas(...args),
}));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/server/decisions', () => ({
  getClientShares: () => ({
    openShare,
    peekShare: async () => peeked,
  }),
  getDecisions: vi.fn(),
}));
vi.mock('@/server/workspace', () => ({ getWorkspaces: () => ({ getBranding }), inActiveWorkspace: vi.fn() }));
vi.mock('@credalent/workspaces/composition', () => ({
  // AIV-P1-449: read in the same scoped transaction as the colour.
  timeZoneAsSystem: async (tx: { scope: string }, workspaceId: string) => {
    if (tx.scope !== workspaceId) throw new Error('read outside the transaction’s workspace');
    return workspaceId === W1 ? 'Europe/London' : 'Asia/Dubai';
  },
}));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
vi.mock('@/server/auth', () => ({ getIdentity: vi.fn() }));
const itemsButNotes = vi.fn(async (_ctx: { workspaceId: string }, _ids: string[]) => new Set<string>());
vi.mock('@/server/evidence', () => ({
  readItemIdsButNotes: (ctx: { workspaceId: string }, ids: string[]) => itemsButNotes(ctx, ids),
}));
vi.mock('@/server/jobs', () => ({ getJobs: vi.fn() }));
vi.mock('@/server/notifications', () => ({ messageStatuses: vi.fn(), outboundOn: vi.fn() }));
vi.mock('@/server/operator', () => ({ getAudit: vi.fn() }));
vi.mock('@credalent/db/with-workspace', () => ({
  withWorkspace: async (_db: unknown, workspaceId: string, work: (tx: unknown) => Promise<unknown>) => {
    scopedTo(workspaceId);
    return work({ scope: workspaceId });
  },
}));

const load = async () => (await import('./loadClientShare.ts')).loadClientShare(TOKEN);

beforeEach(() => {
  scopedTo.mockClear();
  getBranding.mockClear();
  openShare.mockClear();
});

describe('loadClientShare: the brand colour (AIV-P1-551)', () => {
  // SAFETY: mutation check: scoped the read to W1 whatever the link's workspace -> this test failed
  it.each([
    [W1, '#7A2A5E'],
    [W2, '#FFDA33'],
  ])("reads the colour of the link's own workspace %s only", async (workspaceId, color) => {
    peeked = { workspaceId };
    const loaded = await load();
    expect(scopedTo).toHaveBeenCalledExactlyOnceWith(workspaceId);
    expect(getBranding).toHaveBeenCalledExactlyOnceWith({ tx: { scope: workspaceId }, workspaceId });
    expect(loaded).toMatchObject({
      status: 'open',
      timeZone: workspaceId === W1 ? 'Europe/London' : 'Asia/Dubai',
      brand: { color, onColor: expect.stringMatching(/^#[0-9A-F]{6}$/) },
    });
  });

  it('a link not live when peeked never shows a view whose workspace was not checked', async () => {
    peeked = null;
    expect(await load()).toEqual({ status: 'unknown' });
    expect(scopedTo).not.toHaveBeenCalled();
  });
});

describe('loadClientShare: packs.client off (AIV-P5-043)', () => {
  // SAFETY: mutation check: removed the locked return from loadClientShare -> this test failed (the view was returned)
  // SAFETY: mutation check: asked for the feature after openShare -> this test failed (the link was opened)
  it("holds no pack data and asks about the link's own workspace", async () => {
    peeked = { workspaceId: W2 };
    linkedWorkspaceHas.mockResolvedValueOnce(false);
    expect(await load()).toEqual({ status: 'locked' });
    expect(linkedWorkspaceHas).toHaveBeenCalledWith(W2, 'packs.client');
    expect(getBranding).not.toHaveBeenCalled();
    // Never opened: the recruiter's page must not say the client saw it.
    expect(openShare).not.toHaveBeenCalled();
  });
});

const cite = (itemId: string, label: string, quote: string) => ({ itemId, label, quote, claim: false });

// AIV-P1-785: a view stored before its summaries were kept by source is read so when the link opens.
describe('loadClientShare: a stored view’s summary shows sources by label', () => {
  // SAFETY: mutation check: returned the stored members as they are from clientViewFrom -> this test failed
  it('keeps every label and quotes only the items that may be quoted, checked in the link’s own workspace', async () => {
    const summary = {
      strengths: [{ text: 'Built it.', citations: [cite('work', 'payments-qa', 'authored 212 commits')] }],
      risks: [],
      round1: {
        text: 'She defended it.',
        citations: [cite('note', "Interviewer's scorecard, 26 Nov", 'Synthetic note')],
      },
      recommendation: { action: 'advance', focus: null, citations: [] },
    };
    openShare.mockResolvedValueOnce({
      status: 'open',
      view: { ...VIEW, members: [{ candidateId: 'p1', summary: { status: 'ready', summary } }] },
      sharedAt: new Date(),
      expiresAt: new Date(),
      respondedAt: null,
      responses: [],
      decided: false,
    });
    itemsButNotes.mockResolvedValueOnce(new Set(['work']));
    peeked = { workspaceId: W2 };
    const json = JSON.stringify(await load());
    expect(itemsButNotes).toHaveBeenLastCalledWith(expect.objectContaining({ workspaceId: W2 }), ['work', 'note']);
    expect(json).not.toContain('Synthetic note');
    expect(json).toContain("Interviewer's scorecard, 26 Nov");
    expect(json).toContain('authored 212 commits');
  });
});
