import { log } from '@credalent/observability';
import { describe, expect, it, vi } from 'vitest';
import { FEATURE_KEYS, type EntitlementSubscription, type FeatureKey } from '../domain/entitlements.ts';
import type { Feature } from '../domain/feature.ts';
import type { Plan } from '../domain/plan.ts';
import { entitlementUseCases, type EntitlementPorts, type EntitlementStore } from './workspaceEntitlements.ts';

// AIV-P5-042: what is read, and in which case. Synthetic opaque ids.
const WORKSPACE = '0190d4a2-0000-7000-8000-0000000000a1';
const master: Feature[] = [{ key: 'packs.client', label: 'x', group: 'branding', type: 'on_off', routes: ['/x'] }];
const planNamed = (id: string, kind: 'on' | 'off') =>
  ({ id, name: id, membersIncluded: 1, liveJobs: 1, features: { 'packs.client': { kind } } }) as unknown as Plan;
const running: EntitlementSubscription = {
  planId: 'team',
  members: 3,
  startsOn: '2026-12-01',
  addOns: ['packs.client'],
  overrides: [],
};

function setup(
  {
    stored = null as EntitlementSubscription | null,
    fallback = null as Plan | null,
    subscribed = planNamed('team', 'on') as Plan | null,
  },
  ports: Partial<EntitlementPorts> = {},
) {
  const store: EntitlementStore = {
    subscription: vi.fn(async () => stored),
    plan: vi.fn(async () => subscribed),
    defaultPlan: vi.fn(async () => fallback),
    master: async () => master,
  };
  const uc = entitlementUseCases({
    inTransaction: (work) => work(store),
    pilot: false,
    now: () => new Date('2027-01-15T09:00:00Z'),
    ...ports,
  });
  return { uc, store };
}

describe('the entitlement use case', () => {
  // SAFETY: mutation check: dropped the pilot branch from entitlementsFor -> this test failed
  it('with the pilot on, grants every key and reads nothing', async () => {
    const { uc, store } = setup({ stored: running }, { pilot: true });
    for (const key of FEATURE_KEYS) expect(await uc.check(WORKSPACE, key, 1_000_000)).toBe('allowed');
    expect((await uc.entitlementsFor(WORKSPACE))['core.jobs']).toEqual({ kind: 'on', source: 'pilot' });
    expect(store.subscription).not.toHaveBeenCalled();
  });

  it('reads the subscribed plan and its add-ons while the subscription runs', async () => {
    const { uc, store } = setup({ stored: running });
    expect((await uc.entitlementsFor(WORKSPACE))['packs.client']).toEqual({ kind: 'on', source: 'add-on' });
    expect(store.plan).toHaveBeenCalledWith('team');
    expect(store.defaultPlan).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: skipped subscriptionRuns (used the stored subscription) -> both cases failed
  it.each([
    ['has not started', { ...running, startsOn: '2027-02-01' }],
    ['has ended', { ...running, endsOn: '2027-01-01' }],
  ])('reads the default plan, without the add-ons, when the subscription %s', async (_name, stored) => {
    const { uc, store } = setup({ stored, fallback: planNamed('starter', 'off') });
    expect((await uc.entitlementsFor(WORKSPACE))['packs.client']).toEqual({ kind: 'off', source: 'default-plan' });
    expect(store.plan).not.toHaveBeenCalled();
  });

  // AIV-P5-080: the plan page's read.
  it('names the plan it reads, subscribed or default, with each feature by its label', async () => {
    const feature = { key: 'packs.client', label: 'x' };
    expect(await setup({ stored: running }).uc.planInForce(WORKSPACE)).toEqual({
      name: 'team',
      subscribed: true,
      features: [{ ...feature, entitlement: { kind: 'on', source: 'add-on' } }],
    });
    expect(await setup({ fallback: planNamed('starter', 'off') }).uc.planInForce(WORKSPACE)).toEqual({
      name: 'starter',
      subscribed: false,
      features: [{ ...feature, entitlement: { kind: 'off', source: 'default-plan' } }],
    });
    expect(await setup({}).uc.planInForce(WORKSPACE)).toEqual({
      name: null,
      subscribed: false,
      features: [{ ...feature, entitlement: { kind: 'on', source: 'no-default' } }],
    });
  });

  // SAFETY: mutation check: dropped the pilot branch from planInForce -> this test failed
  it('names no plan with the pilot on, and reads nothing', async () => {
    const { uc, store } = setup({ stored: running }, { pilot: true });
    expect(await uc.planInForce(WORKSPACE)).toBeNull();
    expect(store.subscription).not.toHaveBeenCalled();
  });

  it('fails like any other read when a running subscription has no plan, never granting', async () => {
    const { uc } = setup({ stored: running, subscribed: null });
    await expect(uc.check(WORKSPACE, 'packs.client')).rejects.toThrow('without its plan');
  });

  // SAFETY: mutation check: answered 'allowed' for a key missing from the map -> this test failed
  it.each(['packs.unknown', 'constructor'])('refuses the unknown key %s and logs the key only', async (key) => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
    const { uc } = setup({ stored: running });
    expect(await uc.check(WORKSPACE, key as FeatureKey)).toBe('feature_not_in_plan');
    expect(warn).toHaveBeenCalledExactlyOnceWith({ area: 'billing', key }, 'unknown feature key refused');
    warn.mockRestore();
  });

  it('does not compile for a key outside the list', () => {
    const { uc } = setup({});
    // @ts-expect-error an unknown key is a type error (ADR-023 point 2)
    void (() => uc.check(WORKSPACE, 'packs.unknown'));
  });

  it('reads through the memo it is given, for check too', async () => {
    const seen = new Map<string, ReturnType<typeof uc.entitlementsFor>>();
    const { uc, store } = setup(
      { stored: running },
      { memo: (read) => (id) => seen.get(id) ?? (seen.set(id, read(id)).get(id) as ReturnType<typeof read>) },
    );
    await uc.entitlementsFor(WORKSPACE);
    await uc.check(WORKSPACE, 'packs.client');
    expect(store.subscription).toHaveBeenCalledOnce();
  });
});
