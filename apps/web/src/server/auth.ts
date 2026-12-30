import 'server-only';
import { IdentityError, type IdentityContract } from '@credalent/identity';
import { createIdentity } from '@credalent/identity/composition';
import { log } from '@credalent/observability';
import type { Route } from 'next';
import NextAuth, { customFetch, type AuthError, type NextAuthConfig } from 'next-auth';
import { decode, encode, type JWT } from 'next-auth/jwt';
import Google from 'next-auth/providers/google';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import { cache } from 'react';
import { z } from 'zod';
import { consoleOpenedCookie } from '@/features/ops/domain/ops.ts';
import { REMEMBER_COOKIE, signInPath } from '@/features/sign-in/domain/signIn.ts';
import { getDb, getProbeDb } from './db';
import { env, type WebEnv } from './env';
import { getOperatorTeam } from './operatorTeam';

// Recruiter sign-in (AIV-P0-009, ADR-009): the Entra External ID tenant's recruiter app registration for email with
// password (entered on the tenant's page, so the app never sees a password), and Google directly when configured
// (AIV-P0-928): the tenant cannot create Google users. The session is an encrypted JWT in an HTTP-only cookie holding
// only the identity user id.

// The platform's session lengths; a workspace may only shorten them (its sessionIdleHours and sessionMaxDays, sessionAlive).
const EIGHT_HOURS = 8 * 60 * 60;
const THIRTY_DAYS = 30 * 24 * 60 * 60;
// ADR-012: an operator session also ends after one hour with no request, whatever the sign-in choice.
const ONE_HOUR = 60 * 60;

/**
 * The token's lifetime in seconds at each (re-)issue: 30 days from sign-in with "Keep me signed in", 8 hours from
 * sign-in without, however often it is used; an operator's also restarts a one-hour idle limit on each request (never
 * past that end). Exported for its test.
 */
export function tokenMaxAge(token: Record<string, unknown> | undefined, nowSeconds: number): number {
  const signedInAt = typeof token?.signedInAt === 'number' ? token.signedInAt : nowSeconds;
  const left = signedInAt + (token?.remember ? THIRTY_DAYS : EIGHT_HOURS) - nowSeconds;
  return token?.operator ? Math.min(left, ONE_HOUR) : left;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** The limits the active workspace sets on its members' sessions (AIV-P1-398, workspace settings). */
export type SessionLimits = { idleHours: number; maxDays: number };

// The workspace's limits are read again at most this often: the shortest idle limit is one hour, so a request after an
// hour or more of inactivity always reads them.
const LIMITS_EVERY = ONE_HOUR;
// How often a session records its person as active (AIV-P2-201), in seconds.
const ACTIVE_EVERY = 5 * 60;

/**
 * Whether a session token is still good at `now` (AIV-P1-398): not signed in before the user's sessions were revoked
 * (sign out everywhere), and, when the workspace's limits were read, not idle longer than its "Sign
 * out after inactivity" nor, with "Keep me signed in", older than its "Keep me signed in lasts". Exported for its test.
 */
export function sessionAlive(
  token: Record<string, unknown>,
  now: number,
  validAfter: Date | null,
  limits: SessionLimits | null,
): boolean {
  const signedInAt = typeof token['signedInAt'] === 'number' ? token['signedInAt'] : 0;
  // Whole seconds, like signedInAt: a session signed in the same second as the revocation stays good.
  if (validAfter && signedInAt < Math.floor(validAfter.getTime() / 1000)) return false;
  if (!limits) return true;
  const lastSeen = typeof token['lastSeen'] === 'number' ? token['lastSeen'] : signedInAt;
  if (now - lastSeen > limits.idleHours * ONE_HOUR) return false;
  return !(token['remember'] === true && now - signedInAt > limits.maxDays * 24 * ONE_HOUR);
}

// The ID token's claims, validated at the trust boundary (AGENTS.md 3.7). `email_verified` stays undefined when absent;
// identity decides what counts as verified (ADR-009 point 4).
const idTokenClaims = z.object({
  iss: z.string().min(1),
  sub: z.string().min(1),
  email: z.email(),
  // `.optional()` keeps the key optional: under zod 4 a transform alone makes it required, and External ID omits it.
  email_verified: z
    .unknown()
    .optional()
    .transform((v) => (v === undefined ? undefined : v === true)),
  name: z.string().min(1).optional(),
  // Google's Workspace domain, the tenant's federated-IdP marker and its person id (AIV-P1-397): identity decides trust.
  hd: z.string().optional(),
  idp: z.string().optional(),
  oid: z.string().optional(),
  // How the person signed in (AIV-P1-396): read once at sign-in for the second-factor proof, never stored. A malformed
  // value (a string where a list belongs) counts as absent, so it proves nothing and does not fail the sign-in.
  amr: z.array(z.string()).optional().catch(undefined),
  acr: z.string().optional().catch(undefined),
  auth_time: z.number().int().positive().optional().catch(undefined),
  // The tenant's opaque hint for sign-out (an optional claim on its app registration): without it sign-out asks which account.
  login_hint: z.string().min(1).optional().catch(undefined),
});

/**
 * The time (seconds) the tenant's ID token proves a second factor: `amr` lists "mfa", or `acr` is the value the tenant
 * sets for it (`AUTH_ENTRA_MFA_ACR`); otherwise null. "otp" alone is one factor (an email code instead of a password).
 * Exported for its test.
 */
export function secondFactorAt(claims: unknown, mfaAcr: string | undefined, now: number): number | null {
  const parsed = idTokenClaims.pick({ amr: true, acr: true, auth_time: true }).safeParse(claims);
  if (!parsed.success) return null;
  const { amr, acr, auth_time: authTime } = parsed.data;
  const proven = amr?.includes('mfa') === true || (mfaAcr !== undefined && acr === mfaAcr);
  return proven ? (authTime ?? now) : null;
}

const authMethods = (claims: unknown) => idTokenClaims.shape.amr.parse(Object(claims).amr);
const authContext = (claims: unknown) => idTokenClaims.shape.acr.parse(Object(claims).acr);

const isDiscovery = (input: string | URL | Request) =>
  (input instanceof Request ? input.url : String(input)).endsWith('/.well-known/openid-configuration');

let identity: IdentityContract | undefined;
/**
 * The app's one identity module instance (also used by the workspace context, AIV-P0-010). Our own tenant's issuer is
 * trusted without `email_verified`; with no tenant, none is. Google's issuer is the one the mocked Google plays in tests.
 */
export const getIdentity = (): IdentityContract =>
  (identity ??= createIdentity(getDb(), {
    trustedIssuer: env().auth?.issuer ?? '',
    ...(env().auth?.google?.issuer && { googleIssuer: env().auth?.google?.issuer as string }),
  }));

let sessions: Pick<IdentityContract, 'sessionsValidAfter'> | undefined;
/**
 * The session check's read, on a connection no page or action ever holds: Auth.js deletes the session cookie when the
 * jwt callback throws, so waiting on a busy main pool would sign people out (AIV-P1-552).
 */
const sessionReads = () => (sessions ??= createIdentity(getProbeDb(), { trustedIssuer: '' }));

export const authConfigured = (): boolean => env().auth !== null;

/** "Continue with Google" goes straight to Google; otherwise it opens the tenant's page. */
export const googleConfigured = (): boolean => Boolean(env().auth?.google);

// Auth.js's stable `type` codes (the class name is minified in production); anything else is never echoed.
const AUTH_ERROR_TYPES: ReadonlySet<string> = new Set<AuthError['type'] | 'Configuration'>([
  'AccessDenied',
  'AccountNotLinked',
  'AdapterError',
  'CallbackRouteError',
  'Configuration',
  'CredentialsSignin',
  'DuplicateConditionalUI',
  'EmailSignInError',
  'ErrorPageLoop',
  'EventError',
  'ExperimentalFeatureNotEnabled',
  'InvalidCallbackUrl',
  'InvalidCheck',
  'InvalidEndpoints',
  'InvalidProvider',
  'JWTSessionError',
  'MissingAdapter',
  'MissingAdapterMethods',
  'MissingAuthorize',
  'MissingCSRF',
  'MissingSecret',
  'MissingWebAuthnAutocomplete',
  'OAuthAccountNotLinked',
  'OAuthCallbackError',
  'OAuthProfileParseError',
  'OAuthSignInError',
  'SessionTokenError',
  'SignOutError',
  'UnknownAction',
  'UnsupportedStrategy',
  'UntrustedHost',
  'Verification',
  'WebAuthnVerificationError',
]);

const authErrorCode = (error: Error): string => {
  const type: unknown = (error as { type?: unknown }).type;
  return typeof type === 'string' && AUTH_ERROR_TYPES.has(type) ? type : 'UnknownAuthError';
};

// Auth.js keeps the original error in `cause.err`. Only its class name and a code-shaped `code` are logged, so a
// failed sign-in can be told apart (PKCE, token endpoint, identity refusal) without its message or details.
const CAUSE_NAME = /^(?:[A-Z][A-Za-z]{0,60})?Error$/;
const CAUSE_CODE = /^(?=[A-Za-z0-9_]*[_\d]|[A-Z0-9_]+$)[A-Za-z0-9_]{3,64}$/;
const authErrorCause = (error: Error): Record<string, string> => {
  const err: unknown = (error.cause as { err?: unknown } | undefined)?.err;
  if (!(err instanceof Error)) return {};
  const code: unknown = (err as { code?: unknown }).code;
  return {
    ...(CAUSE_NAME.test(err.name) && { 'credalent.auth.cause': err.name }),
    ...(typeof code === 'string' && CAUSE_CODE.test(code) && { 'credalent.auth.cause_code': code }),
  };
};

// How old Google's `auth_time` may be after `max_age=0` (AIV-P1-399): the round trip and clock skew, nothing more.
const GOOGLE_AUTH_MAX_AGE = 5 * 60;

/**
 * Whether Google's sign-in is fresh enough (AIV-P1-399): an `auth_time` older than five minutes is refused. A token
 * without one passes: Google does not document `auth_time`, so refusing it would refuse every Google sign-in.
 * shortcut: Google may ignore max_age and omit auth_time; then select_account is the only guard, upgrade if Google
 * documents both. Exported for its test.
 */
export const freshGoogleSignIn = (authTime: number | undefined, now: number): boolean =>
  authTime === undefined || now - authTime <= GOOGLE_AUTH_MAX_AGE;

// How far the tenant's clock and ours may differ, in seconds (AIV-P1-772): ahead of now, and before the attempt's start.
const AUTH_TIME_AHEAD = 60;
const AUTH_TIME_BEFORE_START = 10;

/**
 * How the tenant token's `auth_time` reads against the start of this sign-in attempt (AIV-P1-772), and its age in
 * seconds when it is a number. Fresh: a whole number of seconds, at most a minute ahead of now and no earlier than
 * ten seconds before the attempt started. `no_start`: the attempt's start could not be read. Exported for its test.
 */
export function authTimeVerdict(
  authTime: unknown,
  startedAt: number | null,
  now: number,
): { verdict: 'missing' | 'malformed' | 'future' | 'no_start' | 'stale' | 'fresh'; age?: number } {
  if (authTime === undefined) return { verdict: 'missing' };
  if (typeof authTime !== 'number' || !Number.isInteger(authTime) || authTime <= 0) return { verdict: 'malformed' };
  const age = now - authTime;
  if (age < -AUTH_TIME_AHEAD) return { verdict: 'future', age };
  if (startedAt === null) return { verdict: 'no_start', age };
  return { verdict: authTime < startedAt - AUTH_TIME_BEFORE_START ? 'stale' : 'fresh', age };
}

/**
 * Drops `Expires` and `Max-Age` from the session cookie a response sets when its token was signed in without "Keep me
 * signed in" (AIV-P1-399), so the browser ends the session when it closes. Auth.js always dates the cookie; only its
 * route handlers and the proxy set it (`auth()` in a page or action never does). Exported for its test.
 */
export async function browserSessionCookie(
  response: Response,
  side: Pick<SignInSide, 'cookie'>,
  secret: string | string[],
): Promise<Response> {
  const before = response.headers.getSetCookie();
  const after = await Promise.all(
    before.map(async (header) => {
      const [pair = ''] = header.split(';');
      const split = pair.indexOf('=');
      const value = pair.slice(split + 1);
      if (pair.slice(0, split) !== side.cookie || !value) return header;
      const token = await decode({ token: value, secret, salt: side.cookie }).catch(() => null);
      if (!token || token['remember'] === true) return header;
      return header
        .split(/;\s*/)
        .filter((part) => !/^(?:expires|max-age)=/i.test(part))
        .join('; ');
    }),
  );
  if (after.every((header, i) => header === before[i])) return response;
  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  for (const header of after) headers.append('set-cookie', header);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * One side of the sign-in: recruiters, or candidates (candidateAuth.ts, AIV-P0-011). Each side has its own session
 * cookie, its own Auth.js endpoints and its own sign-in page; Auth.js also salts the session encryption with the cookie
 * name, so one side's cookie never decodes on the other.
 */
export type SignInSide = {
  cookie: string;
  /** Prefix of the side's own flow cookies (state, PKCE, nonce, callback URL, CSRF), so two sign-ins never collide. */
  flowCookies: string;
  basePath: string;
  signInPage: string;
  /**
   * The recruiter side (operators sign in on it too): the active workspace's session limits apply, and a signed-in
   * request records the person as active. A candidate belongs to no workspace, and their use is never recorded.
   */
  workspaceLimits?: true;
};

/** The recruiter side; exported for its test (candidateAuth.test.ts). */
export const RECRUITER: SignInSide = {
  cookie: '__Host-credalent-session',
  flowCookies: 'credalent-flow-recruiter',
  basePath: '/api/auth',
  signInPage: '/sign-in',
  workspaceLimits: true,
};

// Auth.js's flow cookies under the side's own names (AIV-P1-396); options as its secure defaults (15 minutes for the
// one-time checks). Secure on localhost too: browsers treat it as a secure origin, as for the session cookie.
const flowCookies = (prefix: string) => {
  const options = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/' };
  const check = { ...options, maxAge: 15 * 60 };
  return {
    callbackUrl: { name: `__Secure-${prefix}.callback-url`, options },
    csrfToken: { name: `__Host-${prefix}.csrf-token`, options },
    pkceCodeVerifier: { name: `__Secure-${prefix}.pkce.code_verifier`, options: check },
    state: { name: `__Secure-${prefix}.state`, options: check },
    nonce: { name: `__Secure-${prefix}.nonce`, options: check },
  };
};

/** The side's PKCE cookie, which Auth.js seals when a sign-in attempt starts and reads on its callback. */
export const pkceCookie = (side: SignInSide): string => flowCookies(side.flowCookies).pkceCodeVerifier.name;

/**
 * Exported for its test (auth.test.ts): the logger and the refusal path must never print personal data, and the
 * session length follows "Keep me signed in". `remember` is that choice, read from the sign-in request; `pkce` is the
 * request's PKCE cookie, whose issue time is when this attempt started (AIV-P1-772).
 */
export function authConfig(
  auth: NonNullable<WebEnv['auth']>,
  remember = false,
  side: SignInSide = RECRUITER,
  pkce?: string,
): NextAuthConfig {
  // Auth.js seals the cookie for 15 minutes under its own name; unreadable or expired, there is no start.
  const attemptStartedAt = async (): Promise<number | null> => {
    const sealed = await decode({ token: pkce ?? '', secret: auth.secret, salt: pkceCookie(side) }).catch(() => null);
    return typeof sealed?.iat === 'number' ? sealed.iat : null;
  };
  return {
    secret: auth.secret,
    basePath: side.basePath,
    // AUTH_URL sets the public origin on Azure (infra/modules/web.bicep); locally and in e2e the request host is trusted.
    trustHost: true,
    providers: [
      {
        id: 'entra',
        name: 'Credalent',
        type: 'oidc',
        issuer: auth.issuer,
        clientId: auth.clientId,
        clientSecret: auth.clientSecret,
        // AIV-P1-772: every sign-in at the tenant asks for the password again, as the provider's own default.
        authorization: { params: { scope: 'openid profile email', prompt: 'login' } },
        checks: ['pkce', 'state', 'nonce'],
        // Auth.js fetches metadata from `${issuer}/.well-known/...`; External ID serves it on the subdomain host.
        [customFetch]: (input: string | URL | Request, init?: RequestInit) =>
          // oauth4webapi passes `signal: undefined`, so the default cannot sit before the spread.
          fetch(isDiscovery(input) ? auth.discovery : input, {
            ...init,
            signal: init?.signal ?? AbortSignal.timeout(10_000),
          }),
      },
      ...(auth.google
        ? [
            Google({
              clientId: auth.google.clientId,
              clientSecret: auth.google.clientSecret,
              // The mocked provider of the end-to-end tests; Google's own issuer otherwise.
              ...(auth.google.issuer && { issuer: auth.google.issuer }),
              // `select_account`: Google always asks which account, so the next person at a shared computer does not
              // land in the previous recruiter's account (Sign out ends only our session). `max_age=0` asks Google to
              // sign the person in again (AIV-P1-399); signIn refuses a token whose `auth_time` is older.
              authorization: { params: { scope: 'openid profile email', prompt: 'select_account', max_age: '0' } },
              checks: ['pkce', 'state', 'nonce'],
            }),
          ]
        : []),
    ],
    // Auth.js's default logger prints causes and details, which can carry an email (AGENTS.md 1.2): codes only.
    logger: {
      error: (error) => log.error({ area: 'auth', code: authErrorCode(error), ...authErrorCause(error) }, 'auth error'),
      warn: (code) => log.warn({ area: 'auth', code }, 'auth warning'),
    },
    pages: { signIn: side.signInPage, error: side.signInPage },
    // The cookie lives as long as the longest session; the token inside expires on its own clock (jwt.encode below).
    session: { strategy: 'jwt', maxAge: THIRTY_DAYS },
    // Each token expires on its own clock (tokenMaxAge); an expired token fails decode and Auth.js drops the cookie.
    jwt: {
      encode: (params) => encode({ ...params, maxAge: tokenMaxAge(params.token, nowSeconds()) }),
    },
    cookies: {
      sessionToken: {
        name: side.cookie,
        options: { httpOnly: true, secure: true, sameSite: 'lax', path: '/' },
      },
      ...flowCookies(side.flowCookies),
    },
    callbacks: {
      // The proxy's check (sessionProxy): no session goes to this side's sign-in, remembering where it was going.
      authorized: ({ request, auth: session }) =>
        Boolean(session?.user?.id) ||
        NextResponse.redirect(
          new URL(signInPath(request.nextUrl.pathname, request.nextUrl.search, side.signInPage), request.url),
        ),
      async signIn({ user, account, profile }) {
        const claims = idTokenClaims.safeParse(profile);
        if (!claims.success) return false;
        // AIV-P1-399: Google was asked for a fresh sign-in (max_age=0); an older one is someone's open Google session.
        if (account?.provider === 'google' && !freshGoogleSignIn(claims.data.auth_time, nowSeconds())) return false;
        // AIV-P1-772: every way into the tenant ends here. The verdict is always logged (a word and an age in seconds,
        // nobody named); with AUTH_ENTRA_REQUIRE_AUTH_TIME only a fresh one signs in.
        // shortcut: off by default, because the tenant sends `auth_time` only as an optional claim; turn it on per
        // environment once its sign-ins log "fresh" (docs/runbooks/recruiter-sign-in.md).
        if (account?.provider !== 'google') {
          const { verdict, age } = authTimeVerdict(Object(profile).auth_time, await attemptStartedAt(), nowSeconds());
          log.info(
            { area: 'auth', 'auth.auth_time': verdict, ...(age !== undefined && { 'auth.auth_time_age': age }) },
            'auth_time',
          );
          if (auth.requireAuthTime === true && verdict !== 'fresh') return false;
        }
        try {
          const found = await getIdentity().upsertUserFromIdToken({
            issuer: claims.data.iss,
            subject: claims.data.sub,
            email: claims.data.email,
            emailVerified: claims.data.email_verified,
            displayName: claims.data.name ?? null,
            hostedDomain: claims.data.hd,
            idp: claims.data.idp,
            objectId: claims.data.oid,
          });
          // Auth.js passes this same `user` object to the jwt callback below (no adapter), so the id travels on, and
          // the stored email (verified, lower-case) is what the operator list is compared with (operator.ts).
          user.id = found.id;
          user.email = found.email;
          return true;
        } catch (error) {
          if (error instanceof IdentityError) return `${side.signInPage}?error=${error.code}`;
          throw error;
        }
      },
      // Only the identity user id, the "Keep me signed in" choice, the sign-in time, whether an operator signed in, the
      // time a second factor was proven and whether it was Google go into the cookie: no name, email, claim or token. A
      // token from before signedInAt existed is dropped (sign in again), or it would slide forever. The operator flag
      // sets the session length only; operator.ts checks the list per request. A person added to
      // the operator team after signing in has no flag: platformOperator() sends them to sign in.
      // Each later request checks the token is still good (sessionAlive) and records the request time (`lastSeen`);
      // a token that is not comes back null, so Auth.js drops the cookie and the proxy sends the person to sign in.
      jwt: async ({ token, user, account, profile }) => {
        const now = nowSeconds();
        if (!user?.id) {
          if (typeof token.signedInAt !== 'number' || !token.sub) return null;
          const userId = token.sub;
          const checkedAt = typeof token['checkedAt'] === 'number' ? token['checkedAt'] : token.signedInAt;
          const due = side.workspaceLimits === true && now - checkedAt >= LIMITS_EVERY;
          const [validAfter, limits] = await Promise.all([
            sessionReads().sessionsValidAfter(userId),
            // Imported here: workspace.ts imports this file.
            due ? import('./workspace').then((w) => w.sessionLimits(userId)) : null,
          ]);
          if (!sessionAlive(token, now, validAfter, limits)) return null;
          // AIV-P2-201: the person's last-active time, at most once every 5 minutes per session; identity's guarded
          // update keeps it to that per person. Recruiter side only: a member is never shown as active because they used
          // the candidate site (ADR-009: the two sides do not tell on each other). It is written on the app's main pool
          // and not waited for, so it can neither hold the probe pool the session checks need nor fail this callback:
          // a slow or failed write never signs anyone out.
          const active =
            side.workspaceLimits === true &&
            now - (typeof token['activeAt'] === 'number' ? token['activeAt'] : 0) >= ACTIVE_EVERY;
          if (active)
            void getIdentity()
              .markActive(userId)
              .catch((error: unknown) =>
                log.warn(
                  { area: 'auth', 'error.type': error instanceof Error ? error.name : 'unknown' },
                  'last active not recorded',
                ),
              );
          return { ...token, lastSeen: now, ...(due && { checkedAt: now }), ...(active && { activeAt: now }) };
        }
        const google = account?.provider === 'google';
        // Owner decision (ADR-012 point 10, amended 9 Dec 2026): a Google sign-in counts as the second factor; the
        // tenant's token must prove one. shortcut: Google's 2-Step Verification is trusted unseen (its token has no
        // amr); /ops moves to Credalent's company Google sign-in with AIV-P1-457.
        const mfaAt = google ? now : secondFactorAt(profile, auth.mfaAcr, now);
        // Why Settings stays locked: method names and the policy value only, never a claim that names a person.
        if (mfaAt === null)
          log.info(
            { area: 'auth', 'auth.amr': authMethods(profile), 'auth.acr': authContext(profile) },
            'no second factor',
          );
        const logoutHint = google ? undefined : idTokenClaims.shape.login_hint.parse(Object(profile).login_hint);
        return {
          sub: user.id,
          remember,
          signedInAt: now,
          lastSeen: now,
          checkedAt: now,
          // The same check as operator.ts (AIV-P2-198); it also records the second factor's time on their team row.
          operator: await getOperatorTeam().signedIn({
            email: user.email ?? '',
            userId: user.id,
            mfaAt: mfaAt === null ? null : new Date(mfaAt * 1000),
          }),
          ...(mfaAt !== null && { mfaAt }),
          ...(google && { google: true }),
          ...(logoutHint && { logoutHint }),
        };
      },
      // What /api/auth/session returns to any script: the user id only. Everything else stays in the encrypted token and
      // is read on the server (sessionProof).
      session: ({ session, token }) => ({ expires: session.expires, user: { id: token.sub ?? '' } }),
    },
  };
}

const recruiterAuth = NextAuth((request) => {
  const settings = env().auth;
  // Callers check authConfigured() first; reaching here without settings is a bug, not a user error.
  if (!settings) throw new Error('Recruiter sign-in is not configured.');
  // Only the sign-in callback request uses it (startSignIn sets it); everywhere else the token already holds the choice.
  return authConfig(
    settings,
    request?.cookies.get(REMEMBER_COOKIE)?.value === '1',
    RECRUITER,
    request?.cookies.get(pkceCookie(RECRUITER))?.value,
  );
});

export const { auth, signIn, signOut } = recruiterAuth;

const recruiterSecret = () => env().auth?.secret ?? [];

/** The Auth.js endpoints, with the session cookie undated when "Keep me signed in" was not ticked (AIV-P1-399). */
export const handlers = {
  GET: async (request: NextRequest) =>
    browserSessionCookie(await recruiterAuth.handlers.GET(request), RECRUITER, recruiterSecret()),
  POST: async (request: NextRequest) =>
    browserSessionCookie(await recruiterAuth.handlers.POST(request), RECRUITER, recruiterSecret()),
};

const endSessionMetadata = z.object({ end_session_endpoint: z.url({ protocol: /^https?$/ }) });

/** The tenant's sign-out URL; `logout_hint` only when the session holds one. Exported for its test. */
export function signOutUrl(endpoint: string, clientId: string, back: string, logoutHint: string | null): string {
  const url = new URL(endpoint);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('post_logout_redirect_uri', back);
  if (logoutHint) url.searchParams.set('logout_hint', logoutHint);
  return url.href;
}

/**
 * The tenant's sign-out address (RP-initiated logout, AIV-P1-399), returning to `returnTo` on this app's public origin;
 * null without one (no AUTH_URL, or the tenant names no end_session_endpoint), and then only our session ends. It
 * names the app by `client_id` and, when the tenant sends one, the account by its opaque `login_hint` as `logout_hint`,
 * so it does not ask which account (AIV-P1-701). Never the ID token, and no email of ours: the session keeps no token
 * (AIV-P1-396). The hint is opaque to the app; what the tenant encodes in it is checked on dev (runbook). The post-logout address must be registered on the app registration (owner step).
 */
async function tenantSignOutUrl(returnTo: string, logoutHint: string | null): Promise<string | null> {
  const { auth: settings, AUTH_URL: origin } = env();
  if (!settings || !origin) return null;
  try {
    const metadata = endSessionMetadata.safeParse(
      await (await fetch(settings.discovery, { signal: AbortSignal.timeout(3000) })).json(),
    );
    if (!metadata.success) return null;
    const back = new URL(returnTo, origin).href;
    return signOutUrl(metadata.data.end_session_endpoint, settings.clientId, back, logoutHint);
  } catch (error) {
    log.warn(
      { area: 'auth', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'end session unavailable',
    );
    return null;
  }
}

/**
 * Ends the caller's own session (clears `__Host-credalent-session`), then redirects. Also clears the console's
 * once-per-session marker, so the next operator session records "ops.console_opened" again (ADR-012). Sign out and
 * "Sign out everywhere" pass `endTenant`: a session signed in through the tenant then goes through the tenant's
 * sign-out on its way to `redirectTo` (AIV-P1-399); Google has none. The consent page's "Use another account"
 * (AIV-P1-262) ends ours only.
 */
export async function endOwnSession(
  redirectTo: string,
  endTenant = false,
  beforeSignOut?: () => Promise<unknown>,
): Promise<void> {
  // Read before signOut: the hint lives in the session being ended.
  const proof = endTenant ? await sessionProof() : null;
  const viaTenant = proof?.google === false;
  // "Sign out everywhere" revokes here: after the read, since a revoked session proves nothing.
  await beforeSignOut?.();
  // Expired with the same attributes: a __Host- cookie is only replaced by a Secure, path=/ one.
  (await cookies()).set({ ...consoleOpenedCookie(''), maxAge: 0 });
  await signOut({ redirect: false });
  redirect(((viaTenant && (await tenantSignOutUrl(redirectTo, proof.logoutHint))) || redirectTo) as Route);
}

/**
 * The proxy form of `auth`: runs the `authorized` callback above and re-issues the session cookie, which ends 8 hours
 * (or 30 days with "Keep me signed in") after sign-in, and an operator's after one idle hour (tokenMaxAge); undated
 * without "Keep me signed in" (browserSessionCookie).
 */
// shortcut: next-auth stays on 5.0.0-beta.32 and this code relies on beta internals (customFetch, this untyped call); an
// upgrade is deliberate: auth.pin.test.ts fails on any version change. Move to v5 GA (or @auth/nextjs) when it ships (AIV-P1-401, S-20).
export const sessionProxy = async (request: NextRequest, event: NextFetchEvent): Promise<Response> =>
  browserSessionCookie(
    // next-auth's overloads do not type the (request, event) middleware call it supports at runtime.
    await (auth as unknown as (request: NextRequest, event: NextFetchEvent) => Promise<Response>)(request, event),
    RECRUITER,
    recruiterSecret(),
  );

/**
 * What the signed-in session proves, read from its encrypted token on the server only (the browser's session object has
 * none of it): signed in as an operator (its length, tokenMaxAge; the list is checked apart), the time a second factor
 * was proven (or null), whether it was Google, and when it signed in (consent needs a recent sign-in, AIV-P1-398).
 * Null with no live session. Once per request.
 */
export const sessionProof = cache(
  async (): Promise<{
    operator: boolean;
    mfaAt: number | null;
    google: boolean;
    signedInAt: number;
    logoutHint: string | null;
  } | null> => {
    const settings = env().auth;
    const userId = await getSessionUserId();
    if (!settings || !userId) return null;
    const value = (await cookies()).get(RECRUITER.cookie)?.value;
    const token: JWT | null = await decode({
      token: value ?? '',
      secret: settings.secret,
      salt: RECRUITER.cookie,
    }).catch(() => null);
    // The same session getSessionUserId() accepted, or nothing.
    if (token?.sub !== userId || typeof token['signedInAt'] !== 'number') return null;
    return {
      operator: token['operator'] === true,
      mfaAt: typeof token['mfaAt'] === 'number' ? token['mfaAt'] : null,
      google: token['google'] === true,
      signedInAt: token['signedInAt'],
      logoutHint: typeof token['logoutHint'] === 'string' ? token['logoutHint'] : null,
    };
  },
);

// AIV-P1-398: approving an MCP client needs a sign-in this recent, so a copied cookie cannot mint a connector grant.
const RECENT_SIGN_IN = 10 * 60;

/** Whether the session was signed in within the last 10 minutes (the OAuth consent's check). */
export async function signedInRecently(): Promise<boolean> {
  const proof = await sessionProof();
  return proof !== null && nowSeconds() - proof.signedInAt <= RECENT_SIGN_IN;
}

/**
 * The signed-in user's identity id, or null. The one way server code learns who is signed in (AIV-P0-010 builds on it).
 * Once per request: each read checks the session against the database (sessionAlive).
 */
export const getSessionUserId = cache(async (): Promise<string | null> => {
  if (!authConfigured()) return null;
  return (await auth())?.user?.id || null;
});
