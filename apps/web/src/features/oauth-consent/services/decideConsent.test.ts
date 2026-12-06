import { OAuthError } from '@credalent/identity';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decideConsent } from './decideConsent.ts';

// AIV-P1-301: the posted consent request is checked again; one that fails the check shows the 403 page and stores
// nothing, whichever button was chosen. The re-check itself is proven in the identity module and oauth.spec.ts.
const issueCode = vi.fn(async () => 'code-1');
const checkAuthorize = vi.fn();
const forbidden = vi.hoisted(() => vi.fn());
vi.mock('@/server/auth', () => ({ getSessionUserId: async () => 'u1' }));
vi.mock('@/server/publicEntry', () => ({ sessionEntry: (_why: string, handler: unknown) => handler }));
vi.mock('@/server/oauth', () => ({
  checkAuthorize: (...args: unknown[]) => checkAuthorize(...args),
  getOAuth: () => ({ issueCode }),
  oauthServer: () => ({ issuer: 'https://app.credalent.example' }),
  paramsOf: (form: FormData) => Object.fromEntries([...form].map(([k, v]) => [k, String(v)])),
}));
vi.mock('next/navigation', () => ({
  forbidden,
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

const post = (decision: string) => {
  const form = new FormData();
  form.set('decision', decision);
  return decideConsent(form);
};

beforeEach(() => vi.clearAllMocks());

describe('decideConsent', () => {
  // SAFETY: mutation check: replaced redirect(NO_ACCESS) with the callback redirect -> these tests failed
  it.each(['allow', 'deny'])(
    '"%s" on a request that fails the re-check goes to /no-access, with no code',
    async (decision) => {
      checkAuthorize.mockRejectedValueOnce(new OAuthError('invalid_redirect_uri'));
      await expect(post(decision)).rejects.toThrow('NEXT_REDIRECT;/no-access');
      expect(issueCode).not.toHaveBeenCalled();
      expect(forbidden).not.toHaveBeenCalled();
    },
  );

  it('"allow" on a valid request stores a code and returns to the host with it', async () => {
    checkAuthorize.mockResolvedValueOnce({ redirect_uri: 'https://client.credalent.example/cb', state: 's' });
    await expect(post('allow')).rejects.toThrow(
      'NEXT_REDIRECT;https://client.credalent.example/cb?code=code-1&state=s&iss=https%3A%2F%2Fapp.credalent.example',
    );
  });
});
