import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startPlusCheckout } from './startPlusCheckout.ts';

const h = vi.hoisted(() => ({
  userId: null as string | null,
  open: true,
  signedUp: true,
  startCheckout: vi.fn(),
  onSale: null as boolean | null,
  status: null as string | null,
  error: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@credalent/observability', () => ({ log: { error: h.error } }));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => h.userId }));
vi.mock('@/server/candidateAccounts', () => ({
  getCandidateAccounts: () => ({
    withAccount: async () => ({ fullName: h.signedUp ? 'Sara Al Qahtani' : null, workType: 'software_engineering' }),
  }),
}));
vi.mock('@/server/flags', () => ({
  candidateSite: () => {
    if (!h.open) throw new Error('404');
  },
}));
vi.mock('../domain/checkout.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../domain/checkout.ts')>();
  return {
    ...actual,
    // Null is the real rule: nothing new is sold (AIV-P1-802).
    get PLUS_ON_SALE() {
      return h.onSale ?? actual.PLUS_ON_SALE;
    },
  };
});
vi.mock('@/server/candidateBilling', () => ({ getPlusPlan: async () => ({ status: h.status }) }));
vi.mock('@/server/plusPayments', () => ({
  getPlusPayments: () => ({ startCheckout: h.startCheckout }),
}));

const SARA = '0190d4a2-0000-7000-8000-00000000c501';
beforeEach(() => {
  vi.resetAllMocks();
  h.userId = SARA;
  h.open = true;
  h.signedUp = true;
  // The payment itself, as it works once Plus is on sale.
  h.onSale = true;
  h.status = null;
});

describe('startPlusCheckout (AIV-P4-004)', () => {
  it('opens the page for the session’s own account', async () => {
    h.startCheckout.mockResolvedValue({ url: 'https://checkout.stripe.example/c/1' });
    expect(await startPlusCheckout()).toEqual({ url: 'https://checkout.stripe.example/c/1' });
    expect(h.startCheckout).toHaveBeenCalledWith(SARA);
  });
  // SAFETY: mutation check: removed the session check -> this test failed (startCheckout was called)
  it('a signed-out visitor is sent to sign in, and Stripe is not asked', async () => {
    h.userId = null;
    await expect(startPlusCheckout()).rejects.toThrow(
      'redirect /candidates/sign-in?next=%2Fcandidates%2Fplus%2Fcheckout',
    );
    expect(h.startCheckout).not.toHaveBeenCalled();
  });
  // SAFETY: mutation check: removed the action's account check -> this test failed (startCheckout was called)
  it('Scenario: A deleted account cannot start a payment from another device (AIV-P4-029)', async () => {
    h.signedUp = false;
    await expect(startPlusCheckout()).rejects.toThrow(
      'redirect /candidates/signup?next=%2Fcandidates%2Fplus%2Fcheckout',
    );
    expect(h.startCheckout).not.toHaveBeenCalled();
  });
  it('is closed with the candidate site', async () => {
    h.open = false;
    await expect(startPlusCheckout()).rejects.toThrow('404');
  });
  it('a Stripe failure answers failed and logs only the error’s name', async () => {
    h.startCheckout.mockRejectedValue(new Error('No such customer: cus_1'));
    expect(await startPlusCheckout()).toBe('failed');
    expect(JSON.stringify(h.error.mock.calls)).not.toContain('cus_1');
  });

  // SAFETY: mutation check: removed the PLUS_ON_SALE refusal in startPlusCheckout -> these five cases failed
  it.each([null, 'pending', 'ended', 'active', 'cancel_at_period_end'])(
    'sells nothing new while no Plus tool is built: a plan that is %s gets no payment page (AIV-P1-802)',
    async (status) => {
      h.onSale = null;
      h.status = status;
      await expect(startPlusCheckout()).rejects.toThrow('redirect /candidates/plans');
      expect(h.startCheckout).not.toHaveBeenCalled();
    },
  );
  it('a renewal that failed is still paid while Plus is not on sale', async () => {
    h.onSale = null;
    h.status = 'past_due';
    h.startCheckout.mockResolvedValue({ url: 'https://invoice.stripe.example/i/1' });
    expect(await startPlusCheckout()).toEqual({ url: 'https://invoice.stripe.example/i/1' });
  });
});
