import type { PlusPlan } from '@credalent/billing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlusCheckoutPage from './page.tsx';

// AIV-P4-004: who gets the payment page.
const h = vi.hoisted(() => ({
  userId: null as string | null,
  signedUp: true,
  plan: null as unknown,
  read: vi.fn(),
  onSale: null as boolean | null,
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@/server/flags', () => ({ candidateSite: () => {} }));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => h.userId }));
vi.mock('@/server/candidateAccounts', () => ({
  getCandidateAccounts: () => ({
    withAccount: async () => ({ fullName: h.signedUp ? 'Sara Al Qahtani' : null, workType: 'software_engineering' }),
  }),
}));
vi.mock('@/server/candidateBilling', () => ({
  plusPrice: () => 'AED 49',
  getPlusPlan: async (userId: string) => {
    h.read(userId);
    return h.plan;
  },
}));
vi.mock('@/server/plusPayments', () => ({ getPlusPayments: () => ({}) }));
vi.mock('@/features/candidate-plus/domain/checkout.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/candidate-plus/domain/checkout.ts')>();
  return {
    ...actual,
    // Null is the real rule: nothing new is sold (AIV-P1-802).
    get PLUS_ON_SALE() {
      return h.onSale ?? actual.PLUS_ON_SALE;
    },
  };
});
vi.mock('./CheckoutView.tsx', () => ({ CheckoutView: () => null }));

const SARA = '0190d4a2-0000-7000-8000-00000000c501';
const member: PlusPlan = {
  plus: true,
  status: 'active',
  until: new Date('2026-12-18T00:00:00.000Z'),
  paid: true,
  atStripe: false,
};
const open = (query: Record<string, string> = {}) =>
  PlusCheckoutPage({ params: Promise.resolve({}), searchParams: Promise.resolve(query) });

beforeEach(() => {
  vi.clearAllMocks();
  h.userId = SARA;
  h.signedUp = true;
  h.onSale = true;
  h.plan = { plus: false, status: null, until: null, paid: false, atStripe: false } satisfies PlusPlan;
});

describe('/candidates/plus/checkout', () => {
  // SAFETY: mutation check: returned an empty page in place of the sign-in redirect -> this test failed (no redirect)
  it('a signed-out visitor signs in first and comes back, and nothing is read', async () => {
    h.userId = null;
    await expect(open({ paid: '1' })).rejects.toThrow(
      `redirect /candidates/sign-in?next=${encodeURIComponent('/candidates/plus/checkout?paid=1')}`,
    );
    expect(h.read).not.toHaveBeenCalled();
  });
  it('a person who has not finished sign-up does that first', async () => {
    h.signedUp = false;
    await expect(open()).rejects.toThrow(
      `redirect /candidates/signup?next=${encodeURIComponent('/candidates/plus/checkout')}`,
    );
  });
  it('Scenario: A Plus member cannot pay twice: they are sent to My applications', async () => {
    h.plan = member;
    await expect(open()).rejects.toThrow('redirect /candidates/me?plus=already');
  });
  it('shows the session’s own plan', async () => {
    expect((await open()).props).toMatchObject({ step: 'order', price: 'AED 49' });
    h.plan = member;
    expect((await open({ paid: '1' })).props).toMatchObject({ step: 'paid' });
    expect(h.read.mock.calls).toEqual([[SARA], [SARA]]);
  });

  it('Plus is not on sale: no order is shown, Plans says it is still being built (AIV-P1-802)', async () => {
    h.onSale = null;
    await expect(open()).rejects.toThrow('redirect /candidates/plans');
  });
  it('a member back from paying, or with a failed renewal, still gets their page', async () => {
    h.onSale = null;
    h.plan = member;
    expect((await open({ paid: '1' })).props).toMatchObject({ step: 'paid' });
    h.plan = { ...member, status: 'past_due' };
    expect((await open()).props).toMatchObject({ step: 'past_due' });
  });
});
