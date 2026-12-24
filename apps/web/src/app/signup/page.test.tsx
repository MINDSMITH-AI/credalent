import { beforeEach, describe, expect, it, vi } from 'vitest';
import SignUpPage from './page.tsx';

// AIV-P1-349: a signed-in person has nothing to sign up for.
const auth = vi.hoisted(() => ({ userId: 'u1' as string | null, google: false, signIn: vi.fn() }));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => auth.userId,
  googleConfigured: () => auth.google,
  signIn: auth.signIn,
}));
vi.mock('@/features/sign-in/services/startSignIn.ts', () => ({ startSignIn: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

const open = (next?: string) =>
  SignUpPage({ searchParams: Promise.resolve(next ? { next } : {}), params: Promise.resolve({}) });

beforeEach(() => Object.assign(auth, { userId: 'u1', google: false }));

describe('the sign-up page (server)', () => {
  // SAFETY: mutation check: read `next` in /signup without safeNext -> this test failed
  it.each([
    ['/app/jobs/new', '/app/jobs/new'],
    ['https://evil.credalent.example/oauth/consent', '/app'],
    ['//evil.credalent.example/oauth/consent', '/app'],
  ])('keeps only a safe next for a signed-in person (%s)', async (next, landing) => {
    await expect(open(next)).rejects.toThrow(new RegExp(`^NEXT_REDIRECT;${landing}$`));
  });

  // AIV-P1-349: viewing the page starts nothing, so it writes no sign-in cookie; only /signup/start does.
  // SAFETY: mutation check: called signIn('entra') in the /signup page render -> this test failed
  it('a visitor gets the email link and, where configured, Google, and nothing is started', async () => {
    Object.assign(auth, { userId: null, google: true });
    const form = await open();
    expect(form.props).toMatchObject({ startHref: '/signup/start', google: { next: '/app' } });
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it('a signed-in person who opens sign-up from a consent goes back to the consent page', async () => {
    const next = '/oauth/consent?client_id=c&state=s';
    await expect(SignUpPage({ searchParams: Promise.resolve({ next }), params: Promise.resolve({}) })).rejects.toThrow(
      `NEXT_REDIRECT;${next}`,
    );
  });
});
