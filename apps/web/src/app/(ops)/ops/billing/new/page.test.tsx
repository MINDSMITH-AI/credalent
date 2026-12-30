import { beforeEach, describe, expect, it, vi } from 'vitest';
import NewSubscriptionPage from './page.tsx';

// AIV-P5-028: the page is for operators (the pilot's 404 is tested with operator.ts and the layout). Synthetic ids.
const operator = vi.fn<() => Promise<{ userId: string }>>();
const listPlans = vi.fn(async () => []);
const listFeatures = vi.fn(async () => []);

const facts = vi.fn<(id: string) => Promise<{ id: string; name: string } | null>>();
const account = vi.fn<(id: string) => Promise<{ subscription: object | null } | null>>();
vi.mock('@/server/operator', () => ({
  getWorkspaceFacts: (id: string) => facts(id),
  getWorkspaceSubscription: (id: string) => account(id),
  platformOperator: () => operator(),
  listPlans: () => listPlans(),
  listFeatureMaster: () => listFeatures(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001' });
});

const GULF = '0190d4a2-0000-7000-8000-0000000000a1';
const open = async (query: Record<string, string> = {}) =>
  (await NewSubscriptionPage({ searchParams: Promise.resolve(query) } as PageProps<'/ops/billing/new'>)).props as {
    workspace: unknown;
    today: string;
  };

describe('the create a subscription page (server)', () => {
  it('reads the plans for an operator', async () => {
    await open();
    expect(listPlans).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from the page -> this test failed (the plans were read)
  it('a non-operator is refused before the plans are read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(open()).rejects.toThrow('403');
    expect(listPlans).not.toHaveBeenCalled();
    expect(listFeatures).not.toHaveBeenCalled();
  });

  it('opens with the workspace of the link chosen, from its opaque id', async () => {
    facts.mockResolvedValue({ id: GULF, name: 'Gulf Talent Partners' });
    account.mockResolvedValue({ subscription: null });
    expect((await open({ workspace: GULF })).workspace).toEqual({ id: GULF, name: 'Gulf Talent Partners' });
    expect(facts).toHaveBeenCalledWith(GULF);
  });

  // SAFETY: mutation check: dropped `!account.subscription` from the page -> this test failed
  it('opens empty for no id, a bad one, an unknown workspace or one that has a subscription', async () => {
    account.mockResolvedValue({ subscription: null });
    expect((await open()).workspace).toBeNull();
    expect((await open({ workspace: 'Gulf Talent Partners' })).workspace).toBeNull();
    expect(facts).not.toHaveBeenCalled();
    facts.mockResolvedValue(null);
    expect((await open({ workspace: GULF })).workspace).toBeNull();
    facts.mockResolvedValue({ id: GULF, name: 'Gulf Talent Partners' });
    account.mockResolvedValue({ subscription: {} });
    expect((await open({ workspace: GULF })).workspace).toBeNull();
  });

  // SAFETY: mutation check: offered the UTC day -> this test failed (30 December)
  it.each([
    ['2026-12-30T19:59:00Z', '2026-12-30'],
    ['2026-12-30T20:00:00Z', '2026-12-31'],
    ['2026-12-31T00:00:00Z', '2026-12-31'],
  ])('at %s offers %s, the Gulf day, as the start day', async (at, today) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(at) });
    try {
      expect(await open()).toMatchObject({ today });
    } finally {
      vi.useRealTimers();
    }
  });
});
