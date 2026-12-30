import { generateKeyPairSync, sign } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handlers as recruiter } from './auth';
import { handlers as candidate } from './candidateAuth';

// AIV-P1-772: a whole sign-in through the real Auth.js handlers of each side (the sign-in endpoint, then the callback),
// with the tenant's metadata and token endpoints faked. Synthetic people only (AGENTS.md 1.1).

const ORIGIN = 'https://app.credalent.example';
const ISSUER = 'https://tenant.credalent.example/v2.0';
const settings = vi.hoisted(() => {
  const auth = {
    secret: ['x'.repeat(32)],
    clientId: 'client',
    clientSecret: 'secret',
    issuer: 'https://tenant.credalent.example/v2.0',
    discovery: 'https://tenant.credalent.example/v2.0/.well-known/openid-configuration',
    google: null,
    requireAuthTime: true as boolean,
  };
  return { auth, candidateAuth: auth, platformOperators: new Set<string>() };
});
const upsert = vi.hoisted(() => vi.fn(async () => ({ id: 'user-1', email: 'nadia@example.com' })));
vi.mock('./env', () => ({ env: () => settings }));
vi.mock('./db', () => ({ getDb: () => ({}), getProbeDb: () => ({}) }));
vi.mock('./operatorTeam', () => ({ getOperatorTeam: () => ({ signedIn: async () => false }) }));
vi.mock('@credalent/identity/composition', () => ({
  createIdentity: () => ({ upsertUserFromIdToken: upsert, sessionsValidAfter: async () => null }),
}));

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64 = (value: string | Buffer) => Buffer.from(value).toString('base64url');
const seconds = () => Math.floor(Date.now() / 1000);

const json = (body: object) => Response.json(body, { headers: { 'cache-control': 'no-store' } });

/** The tenant: its metadata, and a token endpoint that answers with `claims` over the request's nonce. */
function tenant(nonce: () => string, claims: () => object) {
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.endsWith('/.well-known/openid-configuration'))
      return json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/authorize`,
        token_endpoint: `${ISSUER}/token`,
        jwks_uri: `${ISSUER}/keys`,
        // Auth.js requires one in the metadata, but reads the profile from the ID token.
        userinfo_endpoint: `${ISSUER}/userinfo`,
        code_challenge_methods_supported: ['S256'],
      });
    const header = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const now = seconds();
    const body = `${header}.${b64(
      JSON.stringify({
        iss: ISSUER,
        aud: 'client',
        sub: 'nadia',
        oid: 'nadia-oid',
        email: 'nadia@example.com',
        iat: now,
        exp: now + 600,
        nonce: nonce(),
        ...claims(),
      }),
    )}`;
    return json({
      access_token: 'access',
      token_type: 'Bearer',
      expires_in: 600,
      id_token: `${body}.${b64(sign('sha256', Buffer.from(body), privateKey))}`,
    });
  });
}

type Side = typeof recruiter;
const jar = (response: Response, into = new Map<string, string>()) => {
  for (const header of response.headers.getSetCookie()) {
    const [pair = ''] = header.split(';');
    into.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
  }
  return into;
};
const cookieHeader = (cookies: Map<string, string>) =>
  [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');

/** Starts a sign-in on Auth.js's own endpoint, then lands the tenant's answer on the callback. */
async function signInThrough(side: Side, base: string, claims: () => object) {
  let nonce = '';
  tenant(() => nonce, claims);
  const csrf = await side.GET(new NextRequest(`${ORIGIN}${base}/csrf`));
  const cookies = jar(csrf);
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  const started = await side.POST(
    new NextRequest(`${ORIGIN}${base}/signin/entra`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: cookieHeader(cookies) },
      body: new URLSearchParams({ csrfToken, callbackUrl: `${ORIGIN}/app` }),
    }),
  );
  jar(started, cookies);
  const authorize = new URL(started.headers.get('location') ?? '');
  nonce = authorize.searchParams.get('nonce') ?? '';
  const callback = await side.GET(
    new NextRequest(`${ORIGIN}${base}/callback/entra?code=c&state=${authorize.searchParams.get('state')}`, {
      headers: { cookie: cookieHeader(cookies) },
    }),
  );
  return { prompt: authorize.searchParams.get('prompt'), callback, set: jar(callback) };
}

const sides = [
  ['recruiter', recruiter, '/api/auth', '__Host-credalent-session', '/sign-in'],
  ['candidate', candidate, '/api/candidate-auth', '__Host-credalent-candidate', '/candidates/sign-in'],
] as const;

beforeEach(() => {
  settings.auth.requireAuthTime = true;
  upsert.mockClear();
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(sides)('a sign-in at the tenant, %s side (AIV-P1-772)', (_side, side, base, session, signInPage) => {
  // Scenario: The server enforces it: the token's auth_time is ten minutes before the attempt started.
  // SAFETY: mutation check: removed the `verdict !== 'fresh'` refusal from signIn -> this and the four rows below failed
  // SAFETY: mutation check: accepted any auth_time under 15 minutes old -> this failed
  it('an auth_time from before this attempt opens no session', async () => {
    const { prompt, callback, set } = await signInThrough(side, base, () => ({ auth_time: seconds() - 600 }));
    expect(prompt).toBe('login');
    expect(callback.status).toBe(302);
    expect(new URL(callback.headers.get('location') ?? '').pathname).toBe(signInPage);
    expect(callback.headers.get('location')).toContain('error=AccessDenied');
    expect(set.get(session) ?? '').toBe('');
    expect(upsert).not.toHaveBeenCalled();
  });

  it.each([
    ['no auth_time', {}],
    ['a string', { auth_time: String(seconds()) }],
    ['milliseconds', { auth_time: Date.now() }],
    ['two minutes ahead', { auth_time: seconds() + 120 }],
  ])('a token with %s opens no session', async (_case, claims) => {
    const { callback, set } = await signInThrough(side, base, () => claims);
    // The sign-in page with an error: ours, or for a string Auth.js's own token check, which comes first.
    expect(callback.headers.get('location')).toContain(`${signInPage}?error=`);
    expect(set.get(session) ?? '').toBe('');
  });

  // Scenario: A new person can still create an account: the token's auth_time is from this attempt.
  // SAFETY: mutation check: the candidate side no longer passed its PKCE cookie -> its test failed (no start, refused)
  it('an auth_time from this attempt signs the person in', async () => {
    const { callback, set } = await signInThrough(side, base, () => ({ auth_time: seconds() }));
    expect(callback.headers.get('location')).toBe(`${ORIGIN}/app`);
    expect(set.get(session)).toMatch(/^ey/);
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  // The owner's switch (docs/runbooks/recruiter-sign-in.md): off, nothing is refused and the verdict is logged.
  it('logs how auth_time read', async () => {
    settings.auth.requireAuthTime = false;
    const { set } = await signInThrough(side, base, () => ({ auth_time: seconds() - 600 }));
    expect(set.get(session)).toMatch(/^ey/);
    const lines = vi.mocked(process.stdout.write).mock.calls.map(([line]) => String(line));
    const line = lines.find((entry) => entry.includes('"auth.auth_time"')) ?? '';
    expect(JSON.parse(line)).toMatchObject({ area: 'auth', 'auth.auth_time': 'stale', msg: 'auth_time' });
    expect(JSON.parse(line)['auth.auth_time_age']).toBeGreaterThanOrEqual(600);
    expect(lines.join('')).not.toMatch(/nadia|example\.com/i);
  });
});
