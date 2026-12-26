import { describe, expect, it, vi } from 'vitest';
import type { BillingContract } from '@credalent/billing';
import { myPlan, plusPrice, requirePlus } from './candidateBilling';

const session = vi.hoisted(() => ({ id: null as string | null }));
vi.mock('./candidateAuth', () => ({ getCandidateSessionUserId: async () => session.id }));
vi.mock('./db', () => ({ getDb: () => ({}) }));

const SARA = '0190d4a2-0000-7000-8000-00000000c501';
const asking = (features: ('tailored_cv' | 'portfolio')[] | null): Pick<BillingContract, 'getEntitlements'> => ({
  getEntitlements: async () => (features ? { plan: 'plus', features } : null),
});

describe('requirePlus (AIV-P4-001)', () => {
  // SAFETY: mutation check: returned null for every signed-in candidate -> the Free case failed (no 403)
  it('refuses a Free candidate with 403 and "This is part of Plus"', async () => {
    session.id = SARA;
    const res = await requirePlus('tailored_cv', { getEntitlements: async () => ({ plan: 'free', features: [] }) });
    expect(res?.status).toBe(403);
    expect(await res?.json()).toEqual({ error: 'This is part of Plus' });
  });
  it('lets a Plus candidate through, but only for a feature they hold', async () => {
    session.id = SARA;
    expect(await requirePlus('tailored_cv', asking(['tailored_cv']))).toBeNull();
    expect((await requirePlus('portfolio', asking(['tailored_cv'])))?.status).toBe(403);
  });
  it('answers 401 with no candidate session and reads no entitlements', async () => {
    session.id = null;
    const getEntitlements = vi.fn();
    expect((await requirePlus('tailored_cv', { getEntitlements }))?.status).toBe(401);
    expect(getEntitlements).not.toHaveBeenCalled();
  });
});

describe('myPlan (AIV-P4-003)', () => {
  it('is visitor with no candidate session, and reads nothing', async () => {
    session.id = null;
    const getEntitlements = vi.fn();
    expect(await myPlan({ getEntitlements })).toBe('visitor');
    expect(getEntitlements).not.toHaveBeenCalled();
  });
  it('is the plan of the session account, asked as itself', async () => {
    session.id = SARA;
    const getEntitlements = vi.fn(async () => ({ plan: 'plus' as const, features: [] }));
    expect(await myPlan({ getEntitlements })).toBe('plus');
    expect(getEntitlements).toHaveBeenCalledWith(SARA, SARA);
    expect(await myPlan({ getEntitlements: async () => ({ plan: 'free', features: [] }) })).toBe('free');
  });
});

// Intl separates the currency with a no-break space.
it('plusPrice is what billing charges, AED 49 (AIV-P4-004)', () => {
  expect(plusPrice().replace(/\s/g, ' ')).toBe('AED 49');
});
