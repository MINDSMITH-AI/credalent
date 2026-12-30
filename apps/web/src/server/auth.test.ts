import { IdentityError } from '@credalent/identity';
import { customFetch } from 'next-auth';
import { decode, encode } from 'next-auth/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authConfig,
  authTimeVerdict,
  browserSessionCookie,
  freshGoogleSignIn,
  secondFactorAt,
  sessionAlive,
  signOutUrl,
  tokenMaxAge,
} from './auth';

// Scenario: A refused sign-in adds nothing (AIV-P0-009): the log line holds no email, name or token (AGENTS.md 1.2).

const upsert = vi.fn();
// AIV-P1-398: when the user's sessions were last revoked, and the active workspace's limits.
const validAfter = vi.fn(async (_userId: string): Promise<Date | null> => null);
const revokeSessions = vi.fn(async (_userId: string) => {});
const markActive = vi.fn(async (_userId: string) => {});
const limits = vi.hoisted(() =>
  vi.fn(async (_userId: string) => null as { idleHours: number; maxDays: number } | null),
);
vi.mock('@credalent/identity/composition', () => ({
  createIdentity: () => ({
    upsertUserFromIdToken: upsert,
    sessionsValidAfter: (id: string) => validAfter(id),
    revokeSessions: (id: string) => revokeSessions(id),
    markActive: (id: string) => markActive(id),
  }),
}));
vi.mock('./workspace', () => ({ sessionLimits: (id: string) => limits(id) }));
vi.mock('./db', () => ({ getDb: () => ({}), getProbeDb: () => ({}) }));
// AIV-P2-198: the operator team, behind its contract: the sign-in asks it who is an operator and tells it the second
// factor's time.
const teamSignedIn = vi.hoisted(() =>
  vi.fn(
    async (input: { email: string; userId: string; mfaAt: Date | null }) => input.email === 'theo.platform@example.com',
  ),
);
vi.mock('./operatorTeam', () => ({ getOperatorTeam: () => ({ signedIn: teamSignedIn }) }));
vi.mock('./env', () => ({
  env: () => ({
    auth: { issuer: 'https://tenant.credalent.example/v2.0' },
    platformOperators: new Set(['theo.platform@example.com']),
  }),
}));

const settings = {
  secret: ['x'.repeat(32)],
  clientId: 'client',
  clientSecret: 'secret',
  issuer: 'https://tenant.credalent.example/v2.0',
  discovery: 'https://tenant.credalent.example/v2.0/.well-known/openid-configuration',
  google: null,
};
const config = authConfig(settings);
const PERSONAL = /nadia|@example\.com|Haddad|eyJ/i;
const profile = {
  iss: 'https://tenant.credalent.example/v2.0',
  sub: 'nadia-google',
  email: 'nadia@example.com',
  email_verified: false,
  name: 'Nadia Haddad',
};

// Everything written: console calls, and the logger's JSON lines on stdout.
function raw() {
  const spies = [
    vi.mocked(console.error),
    vi.mocked(console.warn),
    vi.mocked(console.log),
    vi.mocked(process.stdout.write),
  ];
  return spies.flatMap((spy) => spy.mock.calls.map((args) => args.map(String).join(' ').trim())).filter(Boolean);
}
// Each logger line as "[area] code", anything else verbatim.
function logged() {
  return raw()
    .map((line) => {
      if (!line.startsWith('{')) return line;
      const { area, code } = JSON.parse(line) as { area: string; code: string };
      return `[${area}] ${code}`;
    })
    .join('\n');
}

const silence = () => {
  for (const level of ['error', 'warn', 'log'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
};
// Production minifies Auth.js class names; the stable `type` is what survives.
const minified = (fields: object) => Object.assign(new Error('boom'), { name: 'Q' }, fields);
// The logger's JSON line, for its cause fields (AIV-P0-930).
const line = () => JSON.parse(raw().find((l) => l.startsWith('{')) ?? '{}') as Record<string, unknown>;
// An Auth.js error of `type` wrapping `err` the way Auth.js does, with personal data in the cause's message.
const causedBy = (type: string, err: object) =>
  minified({ type, cause: { err: Object.assign(new Error('nadia.haddad@example.com Nadia Haddad'), err) } });

afterEach(() => vi.restoreAllMocks());

describe('auth logging and refusals never print personal data', () => {
  // Scenario: No personal data reaches the log (AIV-P0-926).
  // SAFETY: mutation check: removed the `logger` line from authConfig (Auth.js default logger) -> this test failed
  // SAFETY: mutation check: logged `${error.message}` instead of the code -> this test failed
  it('the logger prints only the error type, never its message, cause or details', () => {
    silence();
    const error = minified({
      message: 'Failed query: params: nadia.haddad@example.com,Nadia Haddad',
      type: 'CallbackRouteError',
      cause: { err: new Error('eyJhbGciOi token for nadia.haddad@example.com'), details: { name: 'Nadia Haddad' } },
    });
    expect(config.logger?.error).toBeTypeOf('function');
    config.logger?.error?.(error);
    expect(logged()).toBe('[auth] CallbackRouteError');
    expect(raw().join('\n')).not.toMatch(PERSONAL);
    expect(config.debug).not.toBe(true);
  });

  // Scenario Outline: The log line names the Auth.js error type even when the class name is minified.
  it.each(['CallbackRouteError', 'OAuthCallbackError', 'AccessDenied', 'Configuration'])(
    'a minified %s logs its type',
    (type) => {
      silence();
      config.logger?.error?.(minified({ type }));
      expect(logged()).toBe(`[auth] ${type}`);
    },
  );

  // Scenario: An error with no known type logs a fixed fallback.
  it('an error with no Auth.js type logs UnknownAuthError', () => {
    silence();
    config.logger?.error?.(minified({}));
    expect(logged()).toBe('[auth] UnknownAuthError');
  });

  // Scenario: A type value from outside the known list is not echoed.
  // SAFETY: mutation check: echoed `error.type` without the known-list check -> this test failed
  it('a type outside the known list is not echoed', () => {
    silence();
    config.logger?.error?.(minified({ type: 'nadia.haddad@example.com' }));
    expect(logged()).toBe('[auth] UnknownAuthError');
  });

  // Scenario: A token-endpoint failure logs its cause name and code (AIV-P0-930).
  it('a token-endpoint failure logs its cause name and code, never its message', () => {
    silence();
    config.logger?.error?.(
      causedBy('CallbackRouteError', { name: 'ResponseBodyError', code: 'OAUTH_RESPONSE_BODY_ERROR' }),
    );
    expect(line()).toMatchObject({
      code: 'CallbackRouteError',
      'credalent.auth.cause': 'ResponseBodyError',
      'credalent.auth.cause_code': 'OAUTH_RESPONSE_BODY_ERROR',
    });
    expect(line()).not.toHaveProperty('err');
    expect(raw().join('\n')).not.toMatch(PERSONAL);
  });

  // Scenario: A database error in the sign-in step logs its cause. An IdentityError never reaches the logger: the
  // signIn callback turns it into `?error=<code>`; anything else it throws, Auth.js wraps in AccessDenied.
  it('a database error in the sign-in step logs AccessDenied with its cause', () => {
    silence();
    config.logger?.error?.(causedBy('AccessDenied', { name: 'DatabaseError', code: '57P01' }));
    expect(line()).toMatchObject({
      code: 'AccessDenied',
      'credalent.auth.cause': 'DatabaseError',
      'credalent.auth.cause_code': '57P01',
    });
    expect(raw().join('\n')).not.toMatch(PERSONAL);
  });

  // Scenario: A cause whose name or code carries personal data is not echoed.
  // SAFETY: mutation check: logged `err.name` without the CAUSE_NAME check -> this test failed
  // SAFETY: mutation check: logged `err.code` without the CAUSE_CODE check -> this test failed
  it('a cause named with an email and coded with a name is not echoed', () => {
    silence();
    config.logger?.error?.(causedBy('CallbackRouteError', { name: 'nadia.haddad@example.com', code: 'Nadia Haddad' }));
    expect(line()).not.toHaveProperty(['credalent.auth.cause']);
    expect(line()).not.toHaveProperty(['credalent.auth.cause_code']);
    expect(raw().join('\n')).not.toMatch(PERSONAL);
  });

  // shortcut: a class name ending in "Error" is logged as is; class names come from code, not user input.
  it('a plain-word code is not echoed, while an Error class name is', () => {
    silence();
    config.logger?.error?.(causedBy('CallbackRouteError', { name: 'NadiaError', code: 'Nadia' }));
    expect(line()).toMatchObject({ 'credalent.auth.cause': 'NadiaError' });
    expect(line()).not.toHaveProperty(['credalent.auth.cause_code']);
  });

  // Scenario: An error without a cause logs as before.
  it('an error without a cause logs only its area and code', () => {
    silence();
    config.logger?.error?.(minified({ type: 'Configuration' }));
    const pino = new Set(['level', 'time', 'pid', 'hostname', 'msg', 'trace_id', 'span_id', 'trace_flags']);
    const own = Object.fromEntries(Object.entries(line()).filter(([key]) => !pino.has(key)));
    expect(own).toEqual({ area: 'auth', code: 'Configuration' });
  });

  // Scenario: Warnings keep logging their code.
  it('a warning logs its code', () => {
    silence();
    config.logger?.warn?.('debug-enabled');
    expect(logged()).toBe('[auth] debug-enabled');
  });

  it('an unverified email is refused with its code and logs nothing', async () => {
    silence();
    upsert.mockRejectedValueOnce(new IdentityError('unverified_email'));
    const user: { id?: string } = {};
    const result = await config.callbacks?.signIn?.({ user, profile, account: null } as never);
    expect(result).toBe('/sign-in?error=unverified_email');
    expect(user.id).toBeUndefined();
    expect(raw().join('\n')).not.toMatch(PERSONAL);
  });
});

describe('calls to the tenant are time limited', () => {
  // SAFETY: mutation check: spread the caller's init over the signal -> this test failed
  it('keeps the 10 s limit when the caller passes `signal: undefined`, as oauth4webapi does', async () => {
    const fetched = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response());
    vi.stubGlobal('fetch', fetched);
    const provider = config.providers[0] as unknown as {
      [customFetch]: (input: string, init: RequestInit) => Promise<Response>;
    };
    await provider[customFetch](`${settings.issuer}/token`, { method: 'POST', signal: undefined } as never);
    expect(fetched.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    vi.unstubAllGlobals();
  });
});

describe('ID token claims', () => {
  beforeEach(() => upsert.mockReset());

  // Scenario: An explicit email_verified false from another issuer is still not trusted.
  // SAFETY: mutation check: mapped false to undefined in idTokenClaims -> this test failed
  // SAFETY: mutation check: mapped every value except false to true (so 'false' or 0 counted as verified) -> this test failed
  it.each([false, 'false', 0])(
    'passes email_verified %j on as false and refuses as unverified_email',
    async (claim) => {
      upsert.mockRejectedValueOnce(new IdentityError('unverified_email'));
      const foreign = { ...profile, iss: 'https://login.other.credalent.example/v2.0', email_verified: claim };
      const result = await config.callbacks?.signIn?.({ user: {}, profile: foreign, account: null } as never);
      expect(result).toBe('/sign-in?error=unverified_email');
      expect(upsert).toHaveBeenLastCalledWith(expect.objectContaining({ emailVerified: false }));
    },
  );

  // Scenario: A token from our tenant without email_verified signs the recruiter in (External ID never sends it).
  // SAFETY: mutation check: removed `.optional()` from email_verified in idTokenClaims -> this test failed
  it('accepts a token with no email_verified and passes it on as undefined', async () => {
    upsert.mockResolvedValueOnce({ id: 'user-1' });
    const { email_verified: _omitted, ...withoutClaim } = profile;
    const user: { id?: string } = {};
    const result = await config.callbacks?.signIn?.({ user, profile: withoutClaim, account: null } as never);
    expect(result).toBe(true);
    expect(user.id).toBe('user-1');
    expect(upsert).toHaveBeenLastCalledWith(expect.objectContaining({ emailVerified: undefined }));
  });

  // AIV-P1-397: without the tenant's marker a federated sign-in reads as local, trusted with no email_verified.
  // SAFETY: mutation check: dropped `idp` from the upsertUserFromIdToken call -> this test failed
  it("passes the tenant's idp claim on", async () => {
    upsert.mockResolvedValueOnce({ id: 'user-1' });
    const federated = { ...profile, idp: 'google.com' };
    await config.callbacks?.signIn?.({ user: {}, profile: federated, account: null } as never);
    expect(upsert).toHaveBeenLastCalledWith(expect.objectContaining({ idp: 'google.com' }));
  });

  // Scenario: A token missing its email is still refused.
  it('refuses a token with no email', async () => {
    const { email: _omitted, ...withoutEmail } = profile;
    const result = await config.callbacks?.signIn?.({ user: {}, profile: withoutEmail, account: null } as never);
    expect(result).toBe(false);
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe('Continue with Google (AIV-P0-928)', () => {
  const google = { clientId: 'google-client', clientSecret: 'google-secret', issuer: undefined };

  // Scenario: Google not configured: the button opens the tenant's page as before.
  it('has only the tenant provider when Google is not configured', () => {
    const { providers } = authConfig({ ...settings, google: null });
    expect(providers.map((provider) => (typeof provider === 'function' ? provider().id : provider.id))).toEqual([
      'entra',
    ]);
  });

  // Scenario: Shared computer: Google shows the account chooser.
  // SAFETY: mutation check: removed prompt 'select_account' from the Google provider -> this test failed
  it('adds Google, asking which account every time, with PKCE, state and nonce', () => {
    const provider = authConfig({ ...settings, google }).providers[1];
    // Auth.js merges `options` over the provider's defaults when it parses the providers.
    expect(provider).toMatchObject({
      id: 'google',
      issuer: 'https://accounts.google.com',
      options: {
        authorization: { params: { prompt: 'select_account', max_age: '0' } },
        checks: ['pkce', 'state', 'nonce'],
      },
    });
  });

  // Scenario: First-time Google sign-in creates the user: Google's verified email is passed on as verified.
  it('passes a Google token on with its issuer and verified email', async () => {
    upsert.mockResolvedValueOnce({ id: 'user-2' });
    const googleProfile = { ...profile, iss: 'https://accounts.google.com', email_verified: true };
    const result = await config.callbacks?.signIn?.({ user: {}, profile: googleProfile, account: null } as never);
    expect(result).toBe(true);
    expect(upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({ issuer: 'https://accounts.google.com', emailVerified: true }),
    );
  });
});

// Scenario Outline: Session length follows "Keep me signed in". The real Auth.js JWT encode and decode (jose), with the
// token the sign-in callback writes and the one each later request re-issues.
describe('session length follows "Keep me signed in"', () => {
  const salt = '__Host-credalent-session';
  const issue = async (remember: boolean, token: object | null = null) => {
    const { callbacks, jwt } = authConfig(settings, remember);
    const claims = token
      ? await callbacks?.jwt?.({ token } as never)
      : await callbacks?.jwt?.({ token: {}, user: { id: 'user-1' }, account: null } as never);
    // maxAge is what Auth.js passes from `session.maxAge`; the encode override must replace it.
    const encoded = await jwt?.encode?.({ token: claims ?? {}, secret: settings.secret, salt, maxAge: 1 });
    const payload = await decode({ token: encoded ?? '', secret: settings.secret, salt });
    if (!payload?.exp || !payload.iat) throw new Error('no expiry');
    return { payload, lifetime: payload.exp - payload.iat };
  };

  // SAFETY: mutation check: dropped `remember` from the jwt callback's token -> both rows failed
  // SAFETY: mutation check: removed the jwt.encode override (Auth.js's maxAge for every token) -> both rows failed
  it.each([
    ['ticked', true, 30 * 24 * 60 * 60],
    ['unticked', false, 8 * 60 * 60],
  ])('%s: the token expires after its own length', async (_choice, remember, length) => {
    const first = await issue(remember);
    expect(first.lifetime).toBe(length);
    expect(first.payload).toMatchObject({ sub: 'user-1', remember });
    // A later request: the cookie has no remember choice of its own, the token carries it.
    const reissued = await issue(false, first.payload);
    expect(reissued.payload).toMatchObject({ sub: 'user-1', remember });
  });

  const HOUR = 60 * 60;
  const signedInAt = 1_000_000;

  // SAFETY: mutation check: returned THIRTY_DAYS for every remembered token (rolling 30 days) -> this test failed
  it('ticked ends 30 days after sign-in however often it is used', () => {
    expect(tokenMaxAge({ remember: true, signedInAt }, signedInAt + 29 * 24 * HOUR)).toBe(24 * HOUR);
  });

  // Scenario: A session without "Keep me signed in" ends after 8 hours (AIV-P2-060).
  // SAFETY: mutation check: restarted 8 hours on every request (no absolute limit) -> this test failed
  it('unticked ends 8 hours after sign-in however often it is used: at 9 hours the token is already expired', () => {
    expect(tokenMaxAge({ remember: false, signedInAt }, signedInAt + 7 * HOUR)).toBe(HOUR);
    expect(tokenMaxAge({ remember: false, signedInAt }, signedInAt + 9 * HOUR)).toBeLessThanOrEqual(0);
  });

  // Scenario: Operator sessions are short (AIV-P2-060, ADR-012).
  // SAFETY: mutation check: ignored the operator flag in tokenMaxAge -> this test failed
  it('an operator token lives one hour from each request, never past the end of its session', () => {
    expect(tokenMaxAge({ remember: true, signedInAt, operator: true }, signedInAt + 5 * 24 * HOUR)).toBe(HOUR);
    expect(tokenMaxAge({ remember: false, signedInAt, operator: true }, signedInAt + 7.5 * HOUR)).toBe(HOUR / 2);
  });

  it('a request after the session ended gets no session: the re-issued token is expired', async () => {
    const stale = { sub: 'user-1', remember: false, signedInAt: Math.floor(Date.now() / 1000) - 9 * HOUR };
    const { jwt } = authConfig(settings);
    const encoded = await jwt?.encode?.({ token: stale, secret: settings.secret, salt, maxAge: 1 });
    // Auth.js treats a decode failure as no session and clears the cookie.
    await expect(decode({ token: encoded ?? '', secret: settings.secret, salt })).rejects.toThrow('"exp" claim');
  });

  it('a token from before the sign-in time was kept is dropped, so it cannot slide forever', async () => {
    const { callbacks } = authConfig(settings);
    expect(await callbacks?.jwt?.({ token: { sub: 'user-1', remember: false } } as never)).toBeNull();
  });

  it.each([
    ['an operator', 'theo.platform@example.com', true],
    ['a recruiter', 'nadia@example.com', false],
  ])('signing in as %s marks the token operator: %s', async (_who, email, operator) => {
    const { callbacks } = authConfig(settings);
    const token = await callbacks?.jwt?.({ token: {}, user: { id: 'user-1', email }, account: null } as never);
    expect(token).toMatchObject({ operator });
  });

  it('the token holds only the user id, the choice, the sign-in time and the operator flag: no email or name', async () => {
    const { payload } = await issue(true);
    expect(Object.keys(payload).toSorted()).toEqual([
      'checkedAt',
      'exp',
      'iat',
      'jti',
      'lastSeen',
      'operator',
      'remember',
      'signedInAt',
      'sub',
    ]);
  });
});

const signInWith = async (provider: string, profileClaims: object) => {
  const { callbacks } = authConfig(settings);
  return callbacks?.jwt?.({
    token: {},
    user: { id: 'user-1', email: 'pia.platform@example.com' },
    account: { provider } as never,
    profile: { ...profile, ...profileClaims },
  } as never);
};
// AIV-P1-701: kept only from the tenant, so sign-out can name the account without a token or an email.
it("keeps the tenant's login_hint for sign-out, and none for Google or a tenant that sends none", async () => {
  expect(await signInWith('entra', { login_hint: 'opaque-hint' })).toMatchObject({ logoutHint: 'opaque-hint' });
  expect(await signInWith('entra', {})).not.toHaveProperty('logoutHint');
  expect(await signInWith('google', { login_hint: 'opaque-hint' })).not.toHaveProperty('logoutHint');
  expect(await signInWith('entra', { login_hint: 42 })).not.toHaveProperty('logoutHint');
});

const signOutAt = (hint: string | null) =>
  new URL(signOutUrl('https://tenant.example.com/logout', 'client', 'https://app.example.com/sign-in', hint));

// SAFETY: mutation check: set logout_hint even with no hint in signOutUrl -> this test failed
it('names the account at sign-out only with a hint, and never a token or an email', () => {
  expect([...signOutAt(null).searchParams.keys()]).toEqual(['client_id', 'post_logout_redirect_uri']);
  expect(signOutAt('opaque-hint').searchParams.get('logout_hint')).toBe('opaque-hint');
  expect(signOutAt('opaque-hint').searchParams.has('id_token_hint')).toBe(false);
});

const side = (flowCookies: string) =>
  authConfig(settings, false, { cookie: 'c', flowCookies, basePath: '/b', signInPage: '/s' }).cookies;

// AIV-P1-396: the second factor, proven by our tenant's ID token and stored as a time only.
describe('second factor (AIV-P1-396)', () => {
  const NOW = 1_765_000_000;
  // Scenario: An operator without MFA is refused the console / An operator with MFA opens the console.
  // SAFETY: mutation check: counted any amr value (`amr?.length`) as a second factor -> this test failed
  it.each([
    ['no amr', {}, null],
    ['password only', { amr: ['pwd'] }, null],
    ['an email code alone', { amr: ['otp'] }, null],
    ['password and a second factor', { amr: ['pwd', 'mfa'], auth_time: NOW - 5 }, NOW - 5],
    ['mfa without auth_time', { amr: ['mfa'] }, NOW],
    ['a spoofed string, not a list', { amr: 'mfa' }, null],
    ['a look-alike entry', { amr: ['pwd mfa', 'MFA'] }, null],
    ['an acr when none is configured', { acr: 'possessionorinherence' }, null],
  ])('%s: %s', (_case, claims, expected) => {
    expect(secondFactorAt(claims, undefined, NOW)).toBe(expected);
  });

  it("the tenant's own acr counts when configured, and only that value", () => {
    expect(secondFactorAt({ acr: 'possessionorinherence' }, 'possessionorinherence', NOW)).toBe(NOW);
    expect(secondFactorAt({ acr: 'knowledge' }, 'possessionorinherence', NOW)).toBeNull();
  });

  // Scenario: An operator with MFA opens the console: the JWT holds only the time of the second factor, not the claims.
  it('the token holds the time of the second factor and none of the claims', async () => {
    const token = await signInWith('entra', { amr: ['pwd', 'mfa'], acr: 'x', auth_time: NOW });
    expect(token).toMatchObject({ mfaAt: NOW });
    expect(Object.keys(token ?? {}).toSorted()).toEqual([
      'checkedAt',
      'lastSeen',
      'mfaAt',
      'operator',
      'remember',
      'signedInAt',
      'sub',
    ]);
  });

  // Scenario: A Google sign-in counts as the second factor (ADR-012 point 10, amended 9 Dec 2026).
  // SAFETY: mutation check: set mfaAt back to null for Google in the jwt callback -> this test failed
  it('a Google sign-in is marked and counts as the second factor at sign-in, whatever its claims say', async () => {
    const token = await signInWith('google', { amr: ['pwd'] });
    expect(token).toMatchObject({ google: true, mfaAt: token?.['signedInAt'] });
  });

  // Why Settings stays locked: a tenant sign-in with no second factor logs the method names and acr, nothing personal.
  // SAFETY: mutation check: removed 'auth.amr' and 'auth.acr' from the redaction allowlist -> this test failed
  it('a tenant sign-in without a second factor logs its amr and acr and none of the identity claims', async () => {
    silence();
    const token = await signInWith('entra', { amr: ['pwd'], acr: 'knowledge' });
    expect(token?.['mfaAt']).toBeUndefined();
    expect(line()).toMatchObject({ area: 'auth', 'auth.amr': ['pwd'], 'auth.acr': 'knowledge' });
    expect(raw().join(' ')).not.toMatch(/nadia|haddad|pia\.platform/i);
  });

  // Scenario: An operator's Google console session still ends after an hour with no request: the sign-in sets the
  // operator flag as the tenant's does, and tokenMaxAge gives a flagged token one hour (tested above).
  it("a listed operator's Google sign-in carries the operator flag", async () => {
    const { callbacks } = authConfig(settings);
    const token = await callbacks?.jwt?.({
      token: {},
      user: { id: 'user-2', email: 'theo.platform@example.com' },
      account: { provider: 'google' } as never,
      profile,
    } as never);
    expect(token).toMatchObject({ google: true, operator: true });
    // AIV-P2-198: the team row learns who signed in and when the second factor was proven.
    expect(teamSignedIn).toHaveBeenLastCalledWith({
      email: 'theo.platform@example.com',
      userId: 'user-2',
      mfaAt: expect.any(Date),
    });
  });

  // Scenario: The browser cannot learn who is an operator.
  // SAFETY: mutation check: put `operator` back on the session object -> this test failed
  it('the session object any script can read holds the user id only', async () => {
    const { callbacks } = authConfig(settings);
    const session = await callbacks?.session?.({
      session: { expires: 'x' },
      token: { sub: 'user-1', operator: true, mfaAt: NOW, google: true },
    } as never);
    expect(session).toEqual({ expires: 'x', user: { id: 'user-1' } });
  });

  // Scenario: Parallel recruiter and candidate sign-ins do not collide.
  // SAFETY: mutation check: gave both sides the same flow-cookie prefix -> this test failed
  it("each side's flow cookies have their own names", () => {
    const recruiter = side('credalent-flow-recruiter');
    const candidate = side('credalent-flow-candidate');
    for (const name of ['state', 'pkceCodeVerifier', 'nonce', 'callbackUrl', 'csrfToken'] as const) {
      expect(recruiter?.[name]?.name).toContain('credalent-flow-recruiter');
      expect(candidate?.[name]?.name).toContain('credalent-flow-candidate');
    }
  });
});

// AIV-P1-398: sessions end when they should.
describe('session idle limit and revocation (AIV-P1-398)', () => {
  const NOW = 1_765_000_000;
  const MIN = 60;
  const signedIn = { sub: 'user-1', remember: false, signedInAt: NOW - 2 * 60 * MIN };
  const oneHour = { idleHours: 1, maxDays: 30 };

  beforeEach(() => {
    validAfter.mockResolvedValue(null);
    limits.mockResolvedValue(null);
  });

  // Scenario: Idle timeout is enforced / Activity keeps the session alive.
  // SAFETY: mutation check: removed the idle comparison from sessionAlive -> this test failed
  it('a session idle longer than the workspace limit is refused; a recent request keeps it', () => {
    expect(sessionAlive({ ...signedIn, lastSeen: NOW - 61 * MIN }, NOW, null, oneHour)).toBe(false);
    expect(sessionAlive({ ...signedIn, lastSeen: NOW - 20 * MIN }, NOW, null, oneHour)).toBe(true);
  });

  it('"Keep me signed in" ends after the workspace\'s own length, never later', () => {
    const remembered = { ...signedIn, remember: true, signedInAt: NOW - 8 * 24 * 60 * MIN, lastSeen: NOW };
    expect(sessionAlive(remembered, NOW, null, { idleHours: 12, maxDays: 7 })).toBe(false);
    expect(sessionAlive(remembered, NOW, null, { idleHours: 12, maxDays: 30 })).toBe(true);
  });

  // Scenario: Sign out everywhere kills a copied cookie / Password reset revokes sessions.
  it('a session signed in before the revocation is refused; one signed in after, or in the same second, is not', () => {
    const at = new Date((NOW - 60) * 1000 + 700);
    expect(sessionAlive(signedIn, NOW, at, null)).toBe(false);
    expect(sessionAlive({ ...signedIn, signedInAt: NOW - 60 }, NOW, at, null)).toBe(true);
  });

  // SAFETY: mutation check: sessions_valid_after comparison removed from jwt callback -> copied-cookie-refused test failed
  it('copied-cookie-refused: the jwt callback drops a token signed in before the revocation', async () => {
    const { callbacks } = authConfig(settings);
    const token = { ...signedIn, signedInAt: Math.floor(Date.now() / 1000) - 60 };
    expect(await callbacks?.jwt?.({ token } as never)).toMatchObject({ sub: 'user-1' });
    validAfter.mockResolvedValueOnce(new Date());
    expect(await callbacks?.jwt?.({ token } as never)).toBeNull();
    expect(validAfter).toHaveBeenLastCalledWith('user-1');
  });

  it('the jwt callback reads the workspace limits after an hour, records lastSeen, and drops an idle token', async () => {
    const { callbacks } = authConfig(settings);
    const now = Math.floor(Date.now() / 1000);
    const fresh = { ...signedIn, signedInAt: now - 30 * MIN, checkedAt: now - 30 * MIN, lastSeen: now - 30 * MIN };
    expect(await callbacks?.jwt?.({ token: fresh } as never)).toMatchObject({ lastSeen: now });
    expect(limits).not.toHaveBeenCalled();
    limits.mockResolvedValue(oneHour);
    const idle = { ...signedIn, signedInAt: now - 3 * 60 * MIN, checkedAt: now - 61 * MIN, lastSeen: now - 61 * MIN };
    expect(await callbacks?.jwt?.({ token: idle } as never)).toBeNull();
    expect(limits).toHaveBeenCalledWith('user-1');
  });

  // AIV-P2-201: the session asks identity to record the person as active at most once every 5 minutes.
  it('Scenario: Last active is written sparingly: a request 2 minutes after the last record writes nothing, one after 6 does', async () => {
    const { callbacks } = authConfig(settings);
    const now = Math.floor(Date.now() / 1000);
    const token = { ...signedIn, signedInAt: now - 30 * MIN, checkedAt: now, lastSeen: now };
    markActive.mockClear();
    expect(await callbacks?.jwt?.({ token: { ...token, activeAt: now - 2 * MIN } } as never)).toMatchObject({
      activeAt: now - 2 * MIN,
    });
    expect(markActive).not.toHaveBeenCalled();
    expect(await callbacks?.jwt?.({ token: { ...token, activeAt: now - 6 * MIN } } as never)).toMatchObject({
      activeAt: now,
    });
    expect(markActive).toHaveBeenCalledExactlyOnceWith('user-1');
  });

  // SAFETY: mutation check: awaited `markActive` in the jwt callback -> this test timed out (the session check hung)
  it('a write that never answers, or fails, does not hold the session check or sign the person out', async () => {
    const { callbacks } = authConfig(settings);
    const now = Math.floor(Date.now() / 1000);
    const token = { ...signedIn, signedInAt: now - 30 * MIN, checkedAt: now, lastSeen: now };
    markActive.mockReturnValueOnce(new Promise(() => {}));
    expect(await callbacks?.jwt?.({ token } as never)).toMatchObject({ sub: 'user-1', activeAt: now });
    markActive.mockRejectedValueOnce(new Error('down'));
    expect(await callbacks?.jwt?.({ token } as never)).toMatchObject({ sub: 'user-1', activeAt: now });
  });

  // SAFETY: mutation check: removed `side.workspaceLimits === true &&` from the jwt callback -> this test failed
  it('the candidate side never records a person as active (ADR-009)', async () => {
    const { callbacks } = authConfig(settings, false, {
      cookie: '__Host-credalent-candidate',
      flowCookies: 'credalent-flow-candidate',
      basePath: '/api/candidate-auth',
      signInPage: '/candidates/sign-in',
    });
    const now = Math.floor(Date.now() / 1000);
    markActive.mockClear();
    const next = await callbacks?.jwt?.({ token: { ...signedIn, signedInAt: now - 30 * MIN, lastSeen: now } } as never);
    expect(next).toMatchObject({ sub: 'user-1' });
    expect(next).not.toHaveProperty('activeAt');
    expect(markActive).not.toHaveBeenCalled();
  });

  // AIV-P1-398: sign-in itself revokes nothing; only Sign out everywhere does.
  it('a sign-in revokes nothing', async () => {
    revokeSessions.mockClear();
    upsert.mockResolvedValueOnce({ id: 'user-1', email: 'nadia@example.com' });
    await authConfig(settings).callbacks?.signIn?.({ user: {}, profile, account: null } as never);
    expect(revokeSessions).not.toHaveBeenCalled();
  });
});

const respond = (...cookies: string[]) => {
  const headers = new Headers({ location: '/app' });
  for (const cookie of cookies) headers.append('set-cookie', cookie);
  return new Response(null, { status: 302, headers });
};

// AIV-P1-399: sign-out and secrets.
describe('session cookie, Google freshness and secret rotation (AIV-P1-399)', () => {
  const SALT = '__Host-credalent-session';
  const RECRUITER = { cookie: SALT };
  const sealed = (token: object, secret: string | string[] = settings.secret, salt = SALT) =>
    encode({ token, secret, salt, maxAge: 3600 });
  const setCookie = (value: string, name = SALT) =>
    `${name}=${value}; Path=/; Expires=Wed, 07 Jan 2027 10:00:00 GMT; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`;

  // Scenario: Given the issue is reproduced, unticked Keep me signed in gives a session cookie.
  // SAFETY: mutation check: returned the response unchanged from browserSessionCookie -> this test failed
  it('unticked: the session cookie has no Expires or Max-Age; the rest of the response is kept', async () => {
    const other = 'theme=dark; Path=/; Max-Age=100';
    const out = await browserSessionCookie(
      respond(setCookie(await sealed({ sub: 'u', remember: false })), other),
      RECRUITER,
      settings.secret,
    );
    const [session, theme] = out.headers.getSetCookie();
    expect(session).not.toMatch(/expires|max-age/i);
    expect(session).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    expect(theme).toBe(other);
    expect(out.status).toBe(302);
    expect(out.headers.get('location')).toBe('/app');
  });

  // Scenario: Ticked Keep me signed in lasts 30 days.
  it('ticked: the cookie keeps its 30 days; a cleared cookie stays cleared', async () => {
    const kept = setCookie(await sealed({ sub: 'u', remember: true }));
    const cleared = `${SALT}=; Path=/; Max-Age=0`;
    const out = await browserSessionCookie(respond(kept, cleared), RECRUITER, settings.secret);
    expect(out.headers.getSetCookie()).toEqual([kept, cleared]);
  });

  // Scenario: Google asks for a fresh sign-in: a token with an old auth_time is refused.
  // SAFETY: mutation check: removed the freshGoogleSignIn check from signIn -> this test failed
  it('a Google token signed in long ago is refused; a fresh one, or one without auth_time, passes', async () => {
    const now = Math.floor(Date.now() / 1000);
    expect(freshGoogleSignIn(now - 60, now)).toBe(true);
    expect(freshGoogleSignIn(undefined, now)).toBe(true);
    expect(freshGoogleSignIn(now - 3600, now)).toBe(false);
    upsert.mockClear();
    const google = { ...profile, iss: 'https://accounts.google.com', email_verified: true, auth_time: now - 3600 };
    const result = await config.callbacks?.signIn?.({
      user: {},
      profile: google,
      account: { provider: 'google' },
    } as never);
    expect(result).toBe(false);
    expect(upsert).not.toHaveBeenCalled();
  });

  // Scenario: Secret rotation keeps sessions alive: AUTH_SECRET is "new,old".
  // SAFETY: mutation check: passed only the first secret to Auth.js (`secret: auth.secret[0]`) -> this test failed
  it('a session sealed with the old secret is opened with "new,old" and re-sealed with the new one', async () => {
    const [fresh, old] = ['n'.repeat(32), 'o'.repeat(32)];
    const rotated = authConfig({ ...settings, secret: [fresh, old] });
    const token = await sealed({ sub: 'user-1', remember: false, signedInAt: Math.floor(Date.now() / 1000) }, old);
    const opened = await decode({ token, secret: rotated.secret ?? '', salt: SALT });
    if (!opened) throw new Error('not opened');
    expect(opened).toMatchObject({ sub: 'user-1' });
    const resealed = await rotated.jwt?.encode?.({
      token: opened,
      secret: rotated.secret ?? '',
      salt: SALT,
      maxAge: 1,
    });
    expect(await decode({ token: resealed ?? '', secret: fresh, salt: SALT })).toMatchObject({ sub: 'user-1' });
    await expect(decode({ token: resealed ?? '', secret: old, salt: SALT })).rejects.toThrow();
  });

  // Scenario: Recruiter and candidate secrets differ: a candidate session presented to the recruiter side is rejected.
  it('a candidate session copied into the recruiter cookie does not open', async () => {
    const candidate = await sealed({ sub: 'user-1' }, 'c'.repeat(32), '__Host-credalent-candidate');
    await expect(decode({ token: candidate, secret: settings.secret, salt: SALT })).rejects.toThrow();
  });
});

// AIV-P1-772: how a tenant token's auth_time reads against the start of the attempt. The sign-in itself, through the
// Auth.js handlers on both sides, is candidateAuthFlow.test.ts.
describe('auth_time against the start of the sign-in attempt (AIV-P1-772)', () => {
  const START = 1_765_000_000;

  // Scenario: Every way in behaves alike.
  // SAFETY: mutation check: removed prompt 'login' from the tenant provider -> this test failed
  it('the tenant provider asks for the password again by default, on both sides', () => {
    const candidate = { cookie: 'c', flowCookies: 'f', basePath: '/b', signInPage: '/s' };
    for (const { providers } of [authConfig(settings), authConfig(settings, false, candidate)])
      expect(providers[0]).toMatchObject({ id: 'entra', authorization: { params: { prompt: 'login' } } });
  });

  // SAFETY: mutation check: compared auth_time with now minus 15 minutes, not the attempt's start -> the stale rows failed
  // SAFETY: mutation check: removed the `future` verdict -> the future and milliseconds rows failed
  it.each([
    ['at the start', 'fresh', START, 30],
    ['ten seconds of clock difference before the start', 'fresh', START - 10, 40],
    ['a minute ahead of now', 'fresh', START + 90, -60],
    ['ten minutes before the start', 'stale', START - 600, 630],
    ['just past the clock difference', 'stale', START - 11, 41],
    ['more than a minute ahead of now', 'future', START + 91, -61],
    ['milliseconds, not seconds', 'future', START * 1000, START + 30 - START * 1000],
    ['absent', 'missing', undefined, undefined],
    ['a string', 'malformed', String(START), undefined],
    ['a fraction', 'malformed', START + 0.5, undefined],
    ['zero', 'malformed', 0, undefined],
  ])('%s reads %s', (_case, verdict, authTime, age) => {
    expect(authTimeVerdict(authTime, START, START + 30)).toEqual({ verdict, ...(age !== undefined && { age }) });
  });

  it('with no readable start, a well-formed auth_time is not fresh', () => {
    expect(authTimeVerdict(START, null, START + 30)).toEqual({ verdict: 'no_start', age: 30 });
  });
});
