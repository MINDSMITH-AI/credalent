import type { Entitlement, FeatureKey } from '@credalent/billing';
import type { WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { featureLockSchema } from '@/features/shell/domain/featureLock.ts';
import { featureLock, featureState, lockResponse, usesEvidenceCheck } from './features';

// AIV-P5-043: the web guard's decisions. The calculation is billing's (modules/billing/src/domain/entitlements.test.ts);
// here the read, the count and the lock are stubbed. Synthetic ids only.
vi.mock('server-only', () => ({}));
const APPLICATION = vi.hoisted(() => ({ id: 'application-1', receivedAt: new Date('2026-11-01T00:00:00.000Z') }));
const h = vi.hoisted(() => ({
  entitlementsFor: vi.fn(),
  usedThisMonth: vi.fn(async () => 500),
  counted: vi.fn(async () => false),
  applicationOf: vi.fn(async (): Promise<{ id: string; receivedAt: Date } | null> => APPLICATION),
  checkedSince: vi.fn(async () => false),
  claimLimit: vi.fn(),
  seatsUsed: vi.fn(async () => 10),
  listJobs: vi.fn(async () => [{ stage: 'closed' }, { stage: 'round_1' }]),
}));
vi.mock('./entitlements', () => ({
  getWorkspaceEntitlements: () => ({ entitlementsFor: h.entitlementsFor }),
  getUsage: () => ({ usedThisMonth: h.usedThisMonth, counted: h.counted }),
}));
vi.mock('@credalent/intake/composition', () => ({ readApplicationStageAsSystem: h.applicationOf }));
vi.mock('@credalent/evidence/composition', () => ({ readCheckedSinceAsSystem: h.checkedSince }));
vi.mock('@credalent/billing/composition', () => ({ claimLimit: h.claimLimit }));
vi.mock('./jobs', () => ({ getJobs: () => ({ listJobs: h.listJobs }) }));
vi.mock('./workspace', () => ({ getWorkspaces: () => ({ seatsUsed: h.seatsUsed }) }));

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

  it('reads once for one transaction', async () => {
    holds({ 'packs.client': { kind: 'on', source: 'plan' }, 'export.audit': { kind: 'on', source: 'plan' } });
    const request = ctx();
    await featureState(request, 'packs.client');
    await featureState(request, 'export.audit');
    expect(h.entitlementsFor).toHaveBeenCalledOnce();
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

  it.each([
    ['an application never checked or counted', APPLICATION, false, false, true],
    ['an application checked before the meter existed', APPLICATION, true, false, false],
    ['an application already counted', APPLICATION, false, true, false],
    ['someone who did not apply', null, false, false, false],
  ])('a check of %s uses the quota as expected', async (_, application, checked, counted, uses) => {
    h.applicationOf.mockResolvedValueOnce(application);
    h.checkedSince.mockResolvedValue(checked);
    h.counted.mockResolvedValue(counted);
    expect(await usesEvidenceCheck(ctx(), 'candidate-1', 'job-1')).toBe(uses);
  });
});
