import { OAuthError } from '@credalent/identity';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decideConsent } from './decideConsent.ts';

// AIV-P1-301: the posted consent request is checked again; one that fails the check shows the 403 page and stores
// nothing, whichever button was chosen. The re-check itself is proven in the identity module.
const issueCode = vi.fn(async (..._args: unknown[]) => ({ grantId: 'grant-1', code: 'code-1' }));
// AIV-P1-417: Rhea belongs to Northwind and Bluebird (synthetic, personas.md); the stamp is fresh unless a test says.
const NORTHWIND = '0190d4a2-0000-7000-8000-0000000041a1';
const BLUEBIRD = '0190d4a2-0000-7000-8000-0000000041a2';
const fresh = vi.fn(() => true);
const record = vi.fn();
const mine = vi.fn(async () => [{ id: NORTHWIND }, { id: BLUEBIRD }]);
const withWorkspace = vi.fn(async (_s: unknown, workspaceId: string, fn: (ctx: object) => unknown) =>
  fn({ userId: 'u1', workspaceId, tx: 'tx' }),
);
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ listMyWorkspaces: () => mine(), withWorkspace }),
}));
vi.mock('@/server/operator', () => ({ getAudit: () => ({ record }) }));
const checkAuthorize = vi.fn();
const forbidden = vi.hoisted(() => vi.fn());
const recent = vi.fn(async () => true);
vi.mock('@/server/auth', () => ({ getSessionUserId: async () => 'u1', signedInRecently: () => recent() }));
vi.mock('@/server/publicEntry', () => ({ sessionEntry: (_why: string, handler: unknown) => handler }));
vi.mock('@/server/oauth', () => ({
  checkAuthorize: (...args: unknown[]) => checkAuthorize(...args),
  getOAuth: () => ({ issueCode }),
  oauthServer: () => ({ issuer: 'https://app.credalent.example' }),
  startedRecently: () => fresh(),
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

const post = (decision: string, choice: Record<string, string> = { grant_workspace: NORTHWIND }) => {
  const form = new FormData();
  form.set('decision', decision);
  for (const [name, value] of Object.entries(choice)) form.set(name, value);
  return decideConsent(form);
};
const VALID = {
  client_id: 'https://claude.ai/meta.json',
  redirect_uri: 'https://client.credalent.example/cb',
  state: 's',
};

beforeEach(() => vi.clearAllMocks());

describe('decideConsent', () => {
  // SAFETY: mutation check: replaced redirect(NO_ACCESS) with the callback redirect -> these tests failed
  // SAFETY: mutation check: skipped the checkAuthorize re-check in decideConsent -> these tests failed
  it.each(['allow', 'deny'])(
    '"%s" on a request that fails the re-check goes to /no-access, with no code',
    async (decision) => {
      checkAuthorize.mockRejectedValueOnce(new OAuthError('invalid_redirect_uri'));
      await expect(post(decision)).rejects.toThrow('NEXT_REDIRECT;/no-access');
      expect(issueCode).not.toHaveBeenCalled();
      expect(forbidden).not.toHaveBeenCalled();
    },
  );

  // Cancel posts its own form (AIV-P2-243): the request's fields and the decision, none of the person's choices.
  it('"deny" on a valid request returns access_denied with the state, and issues no code', async () => {
    checkAuthorize.mockResolvedValueOnce(VALID);
    const form = new FormData();
    for (const [name, value] of Object.entries(VALID)) form.set(name, value);
    form.set('decision', 'deny');
    await expect(decideConsent(form)).rejects.toThrow(/cb\?error=access_denied&state=s&/);
    expect(issueCode).not.toHaveBeenCalled();
  });

  // Scenario: Consent needs a recent sign-in (AIV-P1-398).
  // SAFETY: mutation check: removed the signedInRecently check from decideConsent -> this test failed
  it('"allow" from a sign-in older than 10 minutes issues no code and signs in again back to the consent', async () => {
    recent.mockResolvedValueOnce(false);
    const form = new FormData();
    form.set('client_id', 'c');
    form.set('decision', 'allow');
    await expect(decideConsent(form)).rejects.toThrow(
      'NEXT_REDIRECT;/sign-in?next=%2Foauth%2Fconsent%3Fclient_id%3Dc&error=sign_in_again',
    );
    expect(issueCode).not.toHaveBeenCalled();
    expect(checkAuthorize).not.toHaveBeenCalled();
  });

  // Scenario: Consent with a fresh sign-in issues the code, and the grant is audited (AIV-P1-398, AIV-P1-417).
  it('"allow" on a valid request stores a code bound to the chosen workspace, audits it last, and returns', async () => {
    checkAuthorize.mockResolvedValueOnce(VALID);
    await expect(post('allow')).rejects.toThrow(
      'NEXT_REDIRECT;https://client.credalent.example/cb?code=code-1&state=s&iss=https%3A%2F%2Fapp.credalent.example',
    );
    expect(withWorkspace).toHaveBeenCalledWith({ userId: 'u1' }, NORTHWIND, expect.any(Function));
    expect(issueCode).toHaveBeenCalledWith('u1', VALID, { workspaceId: NORTHWIND, scope: 'read' }, expect.anything());
    expect(record).toHaveBeenCalledWith(
      { tx: 'tx', workspaceId: NORTHWIND, actor: { type: 'user', id: 'u1' } },
      {
        action: 'connector.grant_created',
        subject: { type: 'member', id: 'u1' },
        after: { grantId: 'grant-1', client: 'Claude', scope: 'read' },
      },
    );
  });

  // Scenario: Given the issue is reproduced, a requested scope is ignored today.
  it("the scope is the person's choice, read only unless they chose more; never the client's parameter", async () => {
    checkAuthorize.mockResolvedValue({ ...VALID, scope: 'write' });
    await post('allow', { grant_workspace: BLUEBIRD, scope: 'write' }).catch(() => {});
    expect(issueCode).toHaveBeenLastCalledWith(
      'u1',
      expect.anything(),
      { workspaceId: BLUEBIRD, scope: 'read' },
      expect.anything(),
    );
    await post('allow', { grant_workspace: BLUEBIRD, grant_scope: 'write' }).catch(() => {});
    expect(issueCode).toHaveBeenLastCalledWith(
      'u1',
      expect.anything(),
      { workspaceId: BLUEBIRD, scope: 'write' },
      expect.anything(),
    );
    await post('allow', { grant_workspace: BLUEBIRD, grant_scope: 'admin' }).catch(() => {});
    expect(issueCode).toHaveBeenLastCalledWith(
      'u1',
      expect.anything(),
      { workspaceId: BLUEBIRD, scope: 'read' },
      expect.anything(),
    );
    checkAuthorize.mockReset();
  });

  // SAFETY: mutation check: removed the own-workspace check from decideConsent -> this test failed
  it("a workspace that is not one of the person's own, or none, stores nothing", async () => {
    checkAuthorize.mockResolvedValue(VALID);
    for (const choice of [{ grant_workspace: '0190d4a2-0000-7000-8000-0000000041ff' }, {}])
      await expect(post('allow', choice)).rejects.toThrow('NEXT_REDIRECT;/no-access');
    expect(issueCode).not.toHaveBeenCalled();
    checkAuthorize.mockReset();
  });

  // Scenario: A stale consent request expires.
  // SAFETY: mutation check: removed the startedRecently check from decideConsent -> this test failed
  it('an answer more than 5 minutes after the host started goes back to the consent page, which says so; no code', async () => {
    checkAuthorize.mockResolvedValueOnce(VALID);
    fresh.mockReturnValueOnce(false);
    await expect(post('allow')).rejects.toThrow('NEXT_REDIRECT;/oauth/consent?');
    expect(issueCode).not.toHaveBeenCalled();
  });
});
