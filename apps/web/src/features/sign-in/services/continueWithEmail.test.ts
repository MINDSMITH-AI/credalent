import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P1-531: the email-first step. Synthetic addresses only.
const state = vi.hoisted(() => ({ configured: true, exists: false, allowed: true }));
const startSignIn = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock('@/server/auth', () => ({
  authConfigured: () => state.configured,
  getIdentity: () => ({ emailExists: async () => state.exists }),
}));
vi.mock('@/server/publicEntry', () => ({ publicEntry: (_why: string, handler: unknown) => handler }));
vi.mock('./limit', () => ({ emailCheckAllowed: async () => state.allowed }));
vi.mock('./startSignIn', () => ({ startSignIn }));

import { continueWithEmail } from './continueWithEmail';

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const password = (email: string, next = '/app') => form({ method: 'password', email, next });

beforeEach(() => {
  Object.assign(state, { configured: true, exists: false, allowed: true });
  startSignIn.mockClear();
});

describe('continueWithEmail', () => {
  // SAFETY: mutation check: removed the email from the form passed to startSignIn -> this test failed
  it('Scenario: an address with an account goes to the tenant with its email as the login hint', async () => {
    state.exists = true;
    const data = password('alex@example.com');
    await continueWithEmail(data);
    expect(startSignIn).toHaveBeenCalledWith(data);
    expect(data.get('email')).toBe('alex@example.com');
  });

  // SAFETY: mutation check: skipped the existence check and always signed in -> this test failed
  it('Scenario: an address with no account goes to sign-up, keeping the return path', async () => {
    await expect(continueWithEmail(password('new@example.com'))).rejects.toThrow('redirect:/signup');
    await expect(continueWithEmail(password('new@example.com', '/invite/abc'))).rejects.toThrow(
      'redirect:/signup?next=%2Finvite%2Fabc',
    );
    expect(startSignIn).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the limiter check -> this test failed
  it('past the limit answers like an existing account, so nothing more is learned', async () => {
    state.allowed = false;
    await continueWithEmail(password('new@example.com'));
    expect(startSignIn).toHaveBeenCalledOnce();
  });

  it('refuses a malformed email without asking, and Google skips the check', async () => {
    await expect(continueWithEmail(password('not-an-email'))).rejects.toThrow('redirect:/sign-in');
    const google = form({ method: 'google', next: '/app' });
    await continueWithEmail(google);
    expect(startSignIn).toHaveBeenCalledWith(google);
  });

  it('with no tenant configured leaves the answer to startSignIn', async () => {
    state.configured = false;
    await continueWithEmail(password('new@example.com'));
    expect(startSignIn).toHaveBeenCalledOnce();
  });
});
