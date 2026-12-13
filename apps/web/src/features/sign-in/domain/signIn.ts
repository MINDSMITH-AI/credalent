import { z } from 'zod';

// Recruiter sign-in rules (AIV-P0-009). Pure: no React, no I/O (ADR-003).

/** Where a signed-in recruiter lands: My desk. */
export const DESK = '/app';

const PROBE = 'http://credalent.invalid';

/**
 * Same-origin paths in the recruiter app, the operator console (`/app`, `/ops` and below, AIV-P2-035), an invitation
 * link (`/invite`, AIV-P1-003) or the OAuth consent page (`/oauth/consent`, AIV-P1-224) only: anything
 * else (another origin, `//host`, `/\host`, a scheme, another part of the site, a non-string) becomes the desk. The URL
 * parser decides the origin; the normalised path is checked again because removing dot segments (`/app/..//host`) can
 * leave the recruiter app or the origin.
 */
export function safeNext(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) return DESK;
  const url = URL.parse(value, PROBE);
  const path = url?.origin === PROBE ? `${url.pathname}${url.search}${url.hash}` : DESK;
  return /^\/(?:app|ops|invite|oauth\/consent)(?:[/?#]|$)/.test(path) ? path : DESK;
}

/** Where an admin goes to set the workspace up: Settings. */
export const SETTINGS = '/app/settings';
const SETTINGS_PATH = /^\/app\/settings(?:[/?#]|$)/;

/**
 * `next` for a second-factor step-up (AIV-P1-480): a same-origin /app/settings path, else Settings itself, so a crafted
 * `next` cannot take a signed-in admin anywhere else. `safeNext` has already normalised the path.
 */
export function safeSettingsNext(value: unknown): string {
  const path = safeNext(value);
  return SETTINGS_PATH.test(path) ? path : SETTINGS;
}

/** The sign-in page that asks for a second factor and returns to `path`, sanitised (AIV-P1-396, AIV-P1-480). */
export const secondFactorHref = (path?: unknown) =>
  `/sign-in?${new URLSearchParams({ next: safeSettingsNext(path), error: 'mfa_required' })}`;

/**
 * Whether `?error=mfa_required` is Settings asking for a second factor, not the operator console (`/ops`, AIV-P1-396):
 * then the page says so and returns to a Settings path (`safeSettingsNext`).
 */
export const isSettingsStepUp = (error: string | string[] | undefined, next: unknown) =>
  error === 'mfa_required' && !/^\/ops(?:[/?#]|$)/.test(safeNext(next));

/**
 * The short-lived cookie that carries "Keep me signed in" through the round trip to the tenant (HTTP-only, never in a
 * URL); auth.ts reads it on the sign-in callback to choose the session length (apps/web/src/server/auth.ts).
 */
export const REMEMBER_COOKIE = '__Host-credalent-remember';

/** That cookie, set for 15 minutes when ticked, or cleared (max-age 0). Every way into the tenant sets it. */
export const rememberCookie = (remember: boolean) => ({
  name: REMEMBER_COOKIE,
  value: remember ? '1' : '',
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
  maxAge: remember ? 15 * 60 : 0,
});

/** The sign-in page for a request that needs a session, remembering where it was going, and why when it says. */
export const signInPath = (pathname: string, search: string, page = '/sign-in', error?: 'sign_in_again') =>
  `${page}?${new URLSearchParams({ next: `${pathname}${search}`, ...(error && { error }) })}`;

// Email with password (the recruiter user flow) and Google (direct, AIV-P0-928). A user flow has one email method
// (password, not one-time code), and Microsoft accounts cannot be added to it yet (docs/runbooks/recruiter-sign-in.md). `reset`
// is "Forgot password?": the same user flow, whose own "Forgot password?" link runs the tenant's password reset.
const METHODS = ['password', 'google', 'reset'] as const;

const signInForm = z
  .object({
    method: z.enum(METHODS),
    // A bad email only loses the hint; the tenant's page asks for it again.
    email: z.email().optional().catch(undefined),
    next: z.unknown().transform(safeNext),
    remember: z.unknown().transform((value) => value === 'on'),
  })
  // "Forgot password?" sends no email to the tenant (no login_hint in a URL, AGENTS.md 1.2).
  .transform((form) => (form.method === 'reset' ? { ...form, email: undefined } : form));

/** The posted sign-in form, validated (AGENTS.md 3.7). Throws on an unknown method. */
export const parseSignInForm = (form: FormData) =>
  signInForm.parse({
    method: form.get('method'),
    email: form.get('email') || undefined,
    next: form.get('next'),
    remember: form.get('remember'),
  });

/**
 * Authorisation request parameters for the External ID user flow: email and password are entered on the tenant's own
 * page, so the app never sees a password. Google does not use the tenant (AIV-P0-928, startSignIn).
 */
export function authorizationParams(email: string | undefined): Record<string, string> {
  // `prompt=login`: the tenant always asks for the password again. Sign out ends only our session, so
  // without it the next person at a shared computer could land in the previous recruiter's account.
  // The recruiter's own email, sent only to our tenant to prefill its page; do not copy this for candidates (AIV-P0-011).
  return email ? { prompt: 'login', login_hint: email } : { prompt: 'login' };
}

type SignInError = 'unverifiedEmail' | 'emailNotConfirmed' | 'unavailable' | 'mfaRequired' | 'signInAgain' | 'failed';

/** The message key for `?error=`: ours by name, anything else from Auth.js or the tenant is a generic failure. */
export function signInError(value: string | string[] | undefined): SignInError | null {
  if (value === undefined) return null;
  if (value === 'unverified_email') return 'unverifiedEmail';
  if (value === 'email_not_confirmed') return 'emailNotConfirmed';
  if (value === 'unavailable') return 'unavailable';
  // The console and admin settings need a second factor (AIV-P1-396): signing in again meets the tenant's MFA policy.
  if (value === 'mfa_required') return 'mfaRequired';
  // Connecting an app needs a sign-in in the last 10 minutes (AIV-P1-398).
  if (value === 'sign_in_again') return 'signInAgain';
  return 'failed';
}

/**
 * Where `/signup` sends a visitor (AIV-P1-059): with no tenant, the sign-in page's "not set up" message; signed in,
 * `next` (My desk, or the no-workspace page, when there was none); otherwise null: the tenant's sign-up page, returning
 * to `next`. `next` is already sanitised by `safeNext`.
 */
export function signUpRedirect(configured: boolean, signedIn: boolean, next: string) {
  if (!configured) return '/sign-in?error=unavailable';
  return signedIn ? next : null;
}

/** `/signup`, carrying any return but the desk, so a ChatGPT or Claude consent survives a sign-up on the way. */
export const signUpPath = (next: string) => (next === DESK ? '/signup' : `/signup?${new URLSearchParams({ next })}`);

/** The route that starts the sign-up flow (the `/signup` page's button), carrying any return but the desk. */
export const signUpStartPath = (next: string) =>
  next === DESK ? '/signup/start' : `/signup/start?${new URLSearchParams({ next })}`;

/** `/sign-in`, carrying any return but the desk. */
export const signInHref = (next: string) => (next === DESK ? '/sign-in' : signInPath(next, ''));

// External ID opens its sign-up page for `prompt=create`; a tenant that ignores it shows the same user flow, which
// offers "Sign up". No login_hint: no URL in sign-up carries personal data.
export const SIGN_UP_PARAMS = { prompt: 'create' } as const;
