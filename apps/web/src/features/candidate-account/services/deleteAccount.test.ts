import { beforeEach, expect, it, vi } from 'vitest';
import { deleteMyAccountAndData } from './deleteAccount.ts';

// AIV-P4-006: deleting the account stops its Plus first.
const SARA = '0190d4a2-0000-7000-8000-00000000c501';
const email = 'sara.alqahtani@example.com';
const h = vi.hoisted(() => ({ close: vi.fn(), deleteMine: vi.fn(), signOut: vi.fn() }));
vi.mock('@credalent/observability', () => ({ log: { error: vi.fn() } }));
vi.mock('@/server/flags', () => ({ candidateSite: () => {} }));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => SARA, signOut: h.signOut }));
vi.mock('@/server/candidateAccounts', () => ({ identityEmail: async () => email }));
vi.mock('@/server/candidateApplications', () => ({ deleteMine: h.deleteMine }));
vi.mock('@/server/candidateBilling', () => ({ closeMyPlus: h.close }));

beforeEach(() => vi.resetAllMocks());

// SAFETY: mutation check: AIV-P4-029: removed the second `closeMyPlus` -> this test failed (called once)
it('stops the renewal, deletes the account, then closes what another device opened meanwhile', async () => {
  const order: string[] = [];
  h.close.mockImplementation(async () => void order.push('close'));
  h.deleteMine.mockImplementation(async () => void order.push('delete'));
  await deleteMyAccountAndData({ email });
  expect(order).toEqual(['close', 'delete', 'close']);
  expect(h.close).toHaveBeenCalledWith(SARA);
});

// SAFETY: mutation check: moved the cancellation after deleteMine -> this test failed (the account was deleted)
it('deletes nothing when Stripe could not stop it, so nobody pays for an account that is gone', async () => {
  h.close.mockRejectedValue(new Error('Stripe is away'));
  expect(await deleteMyAccountAndData({ email })).toBe('failed');
  expect(h.deleteMine).not.toHaveBeenCalled();
  expect(h.signOut).not.toHaveBeenCalled();
});

it('a wrong email stops nothing', async () => {
  expect(await deleteMyAccountAndData({ email: 'other@example.com' })).toBe('mismatch');
  expect(h.close).not.toHaveBeenCalled();
});
