import { afterEach, expect, it, vi } from 'vitest';
import { exchangeGitHubCode } from './githubProof';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: vi.fn() }));
vi.mock('./env', () => ({
  env: () => ({
    AUTH_URL: 'https://app.credalent.example',
    GITHUB_PROOF_CLIENT_ID: 'synthetic-id',
    GITHUB_PROOF_CLIENT_SECRET: 'synthetic-secret',
  }),
}));
afterEach(() => vi.unstubAllGlobals());

const github = (grant: object, user: object) => {
  const fetch = vi.fn(async (url: string) => Response.json(url.endsWith('/user') ? user : grant, { status: 200 }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
const grant = { access_token: 'synthetic-token', scope: '', token_type: 'bearer' };

// SAFETY: mutation check: added `token: grant.data.access_token` to what exchangeGitHubCode returns -> this test failed
it('returns only the account id and lower-cased login, never the access token (AIV-P2-111)', async () => {
  const fetch = github(grant, { id: 4242, login: 'Maria-Credalent-Example', email: 'maria@example.com' });
  expect(await exchangeGitHubCode('code', 'verifier')).toStrictEqual({
    accountId: 4242,
    login: 'maria-credalent-example',
  });
  // Asked once each, and neither address carries the code, the token or a login.
  expect(fetch.mock.calls.map(([url]) => url)).toStrictEqual([
    'https://github.com/login/oauth/access_token',
    'https://api.github.com/user',
  ]);
});

it.each([
  ['a grant with repository access', { ...grant, scope: 'repo' }, { id: 1, login: 'maria-credalent-example' }],
  ['a refused code', { error: 'bad_verification_code' }, { id: 1, login: 'maria-credalent-example' }],
  ['an account answer that is not GitHub’s shape', grant, { id: '4242', login: 'maria-credalent-example' }],
  ['a login GitHub would refuse', grant, { id: 1, login: '-maria' }],
])('records nothing for %s', async (_case, granted, user) => {
  github(granted, user);
  expect(await exchangeGitHubCode('code', 'verifier')).toBeNull();
});
