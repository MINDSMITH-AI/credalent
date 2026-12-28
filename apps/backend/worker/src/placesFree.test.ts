import type { WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { placesFree } from './placesFree.ts';

const ctx = { workspaceId: '0190d4a2-0000-7000-8000-0000000000a1' } as WorkspaceContext;
const ports = (trial: number | null, pilot = false) => ({
  entitlements: {
    entitlementsFor: vi.fn(async () => ({ 'core.members': { kind: 'limit', value: 25, source: 'default-plan' } })),
  },
  workspaces: { trialSeatLimit: vi.fn(async () => trial), seatsUsed: vi.fn(async () => 2) },
  claim: vi.fn(async () => {}),
  pilot,
});

describe('the places free for a confirmed list', () => {
  it('a running trial has its own places, else the plan counts', async () => {
    const trial = ports(3);
    expect(await placesFree(trial as never)(ctx)).toBe(1);
    // Under the web app's lock, so two confirmations cannot both count below the limit.
    expect(trial.claim).toHaveBeenCalledWith(ctx);
    expect(await placesFree(ports(null) as never)(ctx)).toBe(23);
    // The pilot never reads the trial.
    expect(await placesFree(ports(3, true) as never)(ctx)).toBe(23);
  });
});
