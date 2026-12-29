import type { Entitlement, FeatureKey } from '@credalent/billing';
import type { WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { featureLockSchema } from '@/features/shell/domain/featureLock.ts';
import { featureLock, featureState, lockResponse, planUsage } from './features';

// AIV-P5-043: the web guard's decisions. The calculation is billing's (modules/billing/src/domain/entitlements.test.ts);
// here the read, the count and the lock are stubbed. Synthetic ids only.
vi.mock('server-only', () => ({}));
const h = vi.hoisted(() => ({
  entitlementsFor: vi.fn(),
  planInForce: vi.fn(),
  usedThisMonth: vi.fn(async () => 500),
  claimLimit: vi.fn(),
  seatsUsed: vi.fn(async () => 10),
  trialSeatLimit: vi.fn(async (): Promise<number | null> => null),
  pilot: false,
  listJobs: vi.fn(async () => [{ stage: 'closed' }, { stage: 'round_1' }]),
}));
vi.mock('./entitlements', () => ({
  getWorkspaceEntitlements: () => ({ entitlementsFor: h.entitlementsFor, planInForce: h.planInForce }),
  getUsage: () => ({ usedThisMonth: h.usedThisMonth }),
}));
vi.mock('@credalent/billing/composition', () => ({ claimLimit: h.claimLimit }));
vi.mock('./jobs', () => ({ getJobs: () => ({ listJobs: h.listJobs }) }));
vi.mock('./workspace', () => ({ getWorkspaces: () => ({ seatsUsed: h.seatsUsed, trialSeatLimit: h.trialSeatLimit }) }));
vi.mock('./flags', () => ({ pilotMode: () => h.pilot }));

const WORKSPACE = '0190d4a2-0000-7000-8000-0000000000a1';
// A new transaction per request: the guard keeps one read for each.
const ctx = () => ({ workspaceId: WORKSPACE, tx: {} }) as unknown as WorkspaceContext;
const holds = (entitlements: Partial<Record<FeatureKey, Entitlement>>) =>
  h.entitlementsFor.mockResolvedValue(entitlements);

beforeEach(() => vi.clearAllMocks());

describe('the web guard', () => {
  it('refuses a feature that is off with the key only: 403', async () => {
    holds({ 'packs.client': { kind: 'off', source: 'plan' } });
    const lock = await featureLock(ctx(), 'packs.client');
    expect(lock).toEqual({ error: 'feature_not_in_plan', feature: 'packs.client' });
    expect(featureLockSchema.parse(lock)).toEqual(lock);
    const response = lockResponse(lock as NonNullable<typeof lock>);
    expect([response.status, await response.json()]).toEqual([403, lock]);
    expect(h.entitlementsFor).toHaveBeenCalledWith(WORKSPACE);
  });

  it('refuses at the limit, counted from stored rows after the claim: 429', async () => {
    holds({ 'core.members': { kind: 'limit', value: 10, source: 'plan' } });
    const lock = await featureLock(ctx(), 'core.members');
    expect(lock).toEqual({ error: 'quota_reached', feature: 'core.members' });
    expect(lockResponse(lock as NonNullable<typeof lock>).status).toBe(429);
    expect(h.claimLimit.mock.invocationCallOrder[0]).toBeLessThan(h.seatsUsed.mock.invocationCallOrder[0] ?? 0);
  });

  it('counts open jobs only, and takes no claim for a page', async () => {
    holds({ 'core.jobs': { kind: 'limit', value: 2, source: 'plan' } });
    expect(await featureState(ctx(), 'core.jobs')).toEqual({ lock: null, used: 1, limit: 2 });
    expect(h.claimLimit).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: counted whatever the entitlement says -> this test failed (the members were counted)
  it.each([
    ['the pilot', { kind: 'on', source: 'pilot' }],
    ['no limit', { kind: 'limit', value: 'unlimited', source: 'plan' }],
  ] as const)('goes ahead and counts nothing with %s', async (_name, held) => {
    holds({ 'core.members': held });
    expect(await featureLock(ctx(), 'core.members')).toBeNull();
    expect(h.seatsUsed).not.toHaveBeenCalled();
    expect(h.claimLimit).not.toHaveBeenCalled();
  });

  // AIV-P5-056: the running trial's places are the members limit, whatever the plan read says.
  it('a running trial limits the members to its places, and the pilot never does', async () => {
    holds({ 'core.members': { kind: 'limit', value: 25, source: 'default-plan' } });
    h.trialSeatLimit.mockResolvedValue(3);
    expect(await featureState(ctx(), 'core.members')).toMatchObject({
      lock: { error: 'quota_reached', feature: 'core.members' },
      limit: 3,
    });
    h.pilot = true;
    holds({ 'core.members': { kind: 'on', source: 'pilot' } });
    expect(await featureLock(ctx(), 'core.members')).toBeNull();
    h.pilot = false;
    h.trialSeatLimit.mockResolvedValue(null);
  });

  it('reads once for one transaction', async () => {
    holds({ 'packs.client': { kind: 'on', source: 'plan' }, 'export.audit': { kind: 'on', source: 'plan' } });
    const request = ctx();
    await featureState(request, 'packs.client');
    await featureState(request, 'export.audit');
    expect(h.entitlementsFor).toHaveBeenCalledOnce();
  });
});

describe('the plan page’s figures (AIV-P5-080)', () => {
  const plan = {
    name: 'Starter',
    subscribed: false,
    features: [
      { key: 'core.members', label: 'Members', entitlement: { kind: 'limit', value: 25, source: 'default-plan' } },
      { key: 'core.jobs', label: 'Live jobs', entitlement: { kind: 'limit', value: 'unlimited', source: 'plan' } },
    ],
  };

  it('counts an unlimited feature too, and a running trial’s places are the members limit', async () => {
    h.planInForce.mockResolvedValue(plan);
    h.trialSeatLimit.mockResolvedValueOnce(3);
    const read = await planUsage(ctx());
    expect(read?.used).toEqual({ 'core.members': 10, 'core.jobs': 1, 'evidence.checks': 500 });
    expect(read?.features.map((f) => f.entitlement)).toEqual([
      { kind: 'limit', value: 3, source: 'plan' },
      plan.features[1]?.entitlement,
    ]);
  });

  it('is null in the pilot, and counts nothing', async () => {
    h.planInForce.mockResolvedValue(null);
    expect(await planUsage(ctx())).toBeNull();
    expect(h.seatsUsed).not.toHaveBeenCalled();
  });
});

describe('evidence checks (AIV-P5-045)', () => {
  it("is refused at this month's meter", async () => {
    holds({ 'evidence.checks': { kind: 'quota', value: 500, source: 'plan' } });
    expect(await featureState(ctx(), 'evidence.checks')).toMatchObject({
      lock: { error: 'quota_reached', feature: 'evidence.checks' },
      used: 500,
    });
    expect(h.usedThisMonth).toHaveBeenCalledWith(WORKSPACE, 'evidence.checks');
  });
});
