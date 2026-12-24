import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startSignIn } from './startSignIn.ts';

// AIV-P0-928: which provider each button starts. Synthetic addresses only.
const state = vi.hoisted(() => ({ google: true }));
const signIn = vi.hoisted(() => vi.fn());
vi.mock('next/headers', () => ({ cookies: async () => ({ set: vi.fn() }) }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock('@/server/auth', () => ({ authConfigured: () => true, googleConfigured: () => state.google, signIn }));
vi.mock('@/server/publicEntry', () => ({ publicEntry: (_why: string, handler: unknown) => handler }));

const form = (method: string) => {
  const data = new FormData();
  data.set('method', method);
  data.set('email', 'alex@example.com');
  return data;
};

beforeEach(() => {
  state.google = true;
  signIn.mockClear();
});

describe('startSignIn', () => {
  // SAFETY: mutation check: sent "Continue with Google" to the tenant (signIn('entra')) in startSignIn -> this test failed
  it('"Continue with Google" goes straight to Google, with no login_hint', async () => {
    await startSignIn(form('google'));
    expect(signIn.mock.calls).toEqual([['google', { redirectTo: '/app' }]]);
  });

  // SAFETY: mutation check: sent method "google" to the tenant when Google is not configured -> this test failed
  it('a posted "google" is refused where Google is not configured, never sent to the tenant', async () => {
    state.google = false;
    await expect(startSignIn(form('google'))).rejects.toThrow('redirect:/sign-in?error=unavailable');
    expect(signIn).not.toHaveBeenCalled();
  });
});
