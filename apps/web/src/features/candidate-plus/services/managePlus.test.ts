import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelPlus, resumePlus } from './managePlus.ts';

const h = vi.hoisted(() => ({ userId: null as string | null, cancel: vi.fn(), resume: vi.fn(), error: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock('@credalent/observability', () => ({ log: { error: h.error } }));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => h.userId }));
vi.mock('@/server/flags', () => ({ candidateSite: () => {} }));
vi.mock('@/server/plusPayments', () => ({ getPlusPayments: () => ({ cancel: h.cancel, resume: h.resume }) }));

const SARA = '0190d4a2-0000-7000-8000-00000000c501';
beforeEach(() => {
  vi.resetAllMocks();
  h.userId = SARA;
});

describe.each([
  ['cancelPlus', cancelPlus, h.cancel],
  ['resumePlus', resumePlus, h.resume],
])('%s (AIV-P4-006)', (_name, action, changed) => {
  it('changes the session’s own Plus', async () => {
    changed.mockResolvedValue(true);
    expect(await action()).toBe('done');
    expect(changed).toHaveBeenCalledExactlyOnceWith(SARA);
  });
  // SAFETY: mutation check: removed the session check in `manage` -> this test failed (it answered done)
  it('a signed-out visitor is sent to sign in, and nothing changes', async () => {
    h.userId = null;
    await expect(action()).rejects.toThrow('redirect /candidates/sign-in?next=%2Fcandidates%2Fplus');
    expect(changed).not.toHaveBeenCalled();
  });
  it('a Stripe failure answers failed and logs only the error’s name', async () => {
    changed.mockRejectedValue(new Error('No such subscription: sub_1'));
    expect(await action()).toBe('failed');
    expect(JSON.stringify(h.error.mock.calls)).not.toContain('sub_1');
  });
});
