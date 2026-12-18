import { createHash } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { finishGitHubCallback } from './githubCallback';

// AIV-P2-111: only the browser that started a sign-in can finish it. Synthetic values only.
const jar = new Map<string, string>();
const finishGitHubProof = vi.fn(async () => 'proven' as const);
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    delete: ({ name }: { name: string }) => jar.delete(name),
  }),
}));
vi.mock('./env', () => ({
  env: () => ({
    AUTH_URL: 'https://app.credalent.example',
    GITHUB_PROOF_CLIENT_ID: 'synthetic-id',
    GITHUB_PROOF_CLIENT_SECRET: 'synthetic-secret',
  }),
}));
vi.mock('./portal', () => ({ getPortal: () => ({ finishGitHubProof }) }));
vi.mock('@/features/evidence-portal', () => ({ portalAllowed: async () => true }));

const STATE = 's'.repeat(43);
const KEY = 'k'.repeat(43);
const cookieFor = (state: string) => `${createHash('sha256').update(state).digest('base64url')}.verifier.${KEY}`;
const callback = () =>
  finishGitHubCallback(
    new Request(`https://app.credalent.example/r/github/callback?state=${STATE}&code=abc`),
    async () => null,
  );
beforeEach(() => {
  jar.clear();
  finishGitHubProof.mockClear();
});

// SAFETY: mutation check: dropped `hash !== digest(state)` from proofCookie -> 'a cookie for another sign-in' failed
it.each([
  ['no cookie', null],
  ['a cookie for another sign-in', cookieFor('o'.repeat(43))],
])('records nothing for %s', async (_case, cookie) => {
  if (cookie) jar.set('github-proof', cookie);
  expect((await callback()).status).toBe(400);
  expect(finishGitHubProof).not.toHaveBeenCalled();
});

it('finishes in the browser that started, once', async () => {
  jar.set('github-proof', cookieFor(STATE));
  expect((await callback()).status).toBe(303);
  expect(finishGitHubProof).toHaveBeenCalledExactlyOnceWith(KEY, STATE, 'abc', 'verifier');
  expect((await callback()).status).toBe(400);
});
