import type { Tx } from '@credalent/db/client';
import { describe, expect, it } from 'vitest';
import type { Entitlement } from '../domain/entitlements.ts';
import { usageUseCases, type UsageStore } from './usage.ts';

const tx = {} as Tx;
const GULF = '0190d4a2-0000-7000-8000-0000000000a1';

function meters(entitlement: Entitlement, at: Date) {
  const added: Parameters<UsageStore['add']>[0][] = [];
  const counted = new Set<string>();
  const use = usageUseCases({
    storeFor: () => ({
      countOnce: async ({ itemId }) => !counted.has(itemId) && Boolean(counted.add(itemId)),
      add: async (unit) => void added.push(unit),
      find: async () => null,
      has: async (_workspaceId, _key, itemId) => counted.has(itemId),
    }),
    timeZoneOf: async () => 'Asia/Dubai',
    entitlementOf: async () => entitlement,
    now: () => at,
  });
  return { use, added };
}

describe('record', () => {
  const unit = { workspaceId: GULF, featureKey: 'evidence.checks' as const, itemId: 'run-1' };

  // SAFETY: mutation check: recorded at a constant AED 5 instead of the plan's price -> this test failed
  it('counts once in the month the check ran, in the workspace time zone, at the price of the plan in force', async () => {
    const price = { amountMinor: 400, currency: 'AED' } as const;
    // Delivered a week later: the month is still the check's.
    const { use, added } = meters(
      { kind: 'quota', value: 500, source: 'plan', overage: price },
      new Date('2027-01-07T00:00:00Z'),
    );
    await use.record(tx, { ...unit, at: new Date('2026-12-31T21:30:00Z') });
    await use.record(tx, { ...unit, at: new Date('2026-12-31T21:30:00Z') });
    expect(added).toMatchObject([{ month: '2027-01', overage: { quota: 500, price } }]);
  });

  // SAFETY: mutation check: passed the quota as overage whatever the plan sells -> this test failed
  it('counts a check for a plan that sells no overage, and records none', async () => {
    const { use, added } = meters({ kind: 'quota', value: 500, source: 'plan' }, new Date('2026-12-15T00:00:00Z'));
    await use.record(tx, { ...unit, at: new Date('2026-12-15T00:00:00Z') });
    expect(added).toMatchObject([{ month: '2026-12', overage: null }]);
  });

  it('gives an empty month as zeros', async () => {
    const { use } = meters({ kind: 'on', source: 'pilot' }, new Date('2026-12-15T00:00:00Z'));
    expect(await use.usageNow(tx, GULF, 'evidence.checks')).toEqual({
      month: '2026-12',
      used: 0,
      overageUnits: 0,
      overage: { amountMinor: 0, currency: 'AED' },
    });
  });
});
