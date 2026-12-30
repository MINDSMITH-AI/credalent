import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route.ts';

// AIV-P1-059: the flow-start route behind "Create your workspace".
const set = vi.hoisted(() => vi.fn());
const signIn = vi.hoisted(() => vi.fn());
vi.mock('next/headers', () => ({ cookies: async () => ({ set }) }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));
vi.mock('@/server/auth', () => ({ authConfigured: () => true, getSessionUserId: async () => null, signIn }));
vi.mock('@/server/publicEntry', () => ({ publicEntry: (_why: string, handler: unknown) => handler }));

const start = (headers: Record<string, string> = {}) =>
  (GET as (request: Request) => Promise<Response | undefined>)(
    new Request('https://app.credalent.example/signup/start', { headers }),
  );

beforeEach(() => {
  set.mockClear();
  signIn.mockClear();
});

describe('/signup/start', () => {
  // A prefetch that landed after a sign-in was sent replaced its state cookie (seen on Azure dev, AIV-P0-009).
  // SAFETY: mutation check: removed the 204 answer from the /signup route -> this test failed
  it.each([{ 'sec-fetch-mode': 'cors' }, { 'sec-fetch-mode': 'navigate', 'sec-purpose': 'prefetch;prerender' }])(
    'answers a prefetch with 204 and starts nothing (%o)',
    async (headers) => {
      expect((await start(headers))?.status).toBe(204);
      expect(set).not.toHaveBeenCalled();
      expect(signIn).not.toHaveBeenCalled();
    },
  );

  // SAFETY: mutation check: removed the rememberCookie(false) line from the /signup route -> this test failed
  it('clears a kept "Keep me signed in" before it starts the sign-up', async () => {
    await start({ 'sec-fetch-mode': 'navigate' });
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ name: '__Host-credalent-remember', maxAge: 0 }));
    expect(signIn).toHaveBeenCalledWith('entra', { redirectTo: '/app' }, expect.anything());
  });

  // AIV-P1-772, Scenarios: Sign-up asks for authentication, Privacy: the same request as sign-in, with no email.
  // SAFETY: mutation check: sent { prompt: 'create' } from the /signup/start route -> this test failed
  it('uses the same request as sign-in, and sends nothing else', async () => {
    await start({ 'sec-fetch-mode': 'navigate' });
    expect(signIn).toHaveBeenCalledWith('entra', { redirectTo: '/app' }, { prompt: 'login' });
  });
});
