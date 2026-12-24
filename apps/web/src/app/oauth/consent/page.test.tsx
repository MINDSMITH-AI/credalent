import { OAuthError } from '@credalent/identity';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ConsentPage from './page.tsx';

// AIV-P1-224, AIV-P1-398: what the consent page refuses before it renders. The posted answer is checked again in
// decideConsent (features/oauth-consent/services/decideConsent.test.ts).
const userId = vi.fn<() => Promise<string | null>>();
const recent = vi.fn<() => Promise<boolean>>();
const checkAuthorize = vi.fn();

vi.mock('@/server/auth', () => ({
  getIdentity: () => ({ getUser: async () => ({ email: 'ap@example.com' }) }),
  getSessionUserId: () => userId(),
  signedInRecently: () => recent(),
}));
vi.mock('@/server/oauth', () => ({
  checkAuthorize: () => checkAuthorize(),
  oauthServer: () => ({ issuer: 'https://app.credalent.example' }),
  startedRecently: () => true,
}));
vi.mock('@/server/workspace', () => ({ getWorkspaces: () => ({}) }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));
vi.mock('@/features/oauth-consent/services/decideConsent.ts', () => ({ decideConsent: vi.fn() }));
vi.mock('@/features/oauth-consent/services/switchConsentAccount.ts', () => ({ switchConsentAccount: vi.fn() }));

const page = () => ConsentPage({ searchParams: Promise.resolve({ client_id: 'c' }), params: Promise.resolve({}) });

beforeEach(() => {
  userId.mockResolvedValue('u1');
  recent.mockResolvedValue(true);
  checkAuthorize.mockResolvedValue({ client_id: 'c' });
});

describe('the consent page (server)', () => {
  it('a request that fails the check, as a tampered one does, is not found', async () => {
    checkAuthorize.mockRejectedValue(new OAuthError('invalid_redirect_uri'));
    await expect(page()).rejects.toThrow('404');
  });

  it('with no session, sends the person to sign in and back to the same request', async () => {
    userId.mockResolvedValue(null);
    await expect(page()).rejects.toThrow('NEXT_REDIRECT;/sign-in?next=%2Foauth%2Fconsent%3Fclient_id%3Dc');
  });

  // Scenario: Consent needs a recent sign-in.
  it('a sign-in older than 10 minutes is asked again before anything is shown', async () => {
    recent.mockResolvedValue(false);
    await expect(page()).rejects.toThrow(
      'NEXT_REDIRECT;/sign-in?next=%2Foauth%2Fconsent%3Fclient_id%3Dc&error=sign_in_again',
    );
  });
});
