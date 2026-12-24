import { decode, encode } from '@auth/core/jwt';
import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { e2eAuthSecret } from '../playwright.config.ts';
import { loadHydrated } from './gallery.ts';
import { choose } from './choose.ts';

type SignInOptions = {
  email?: string;
  /** The sign-in page's button, e.g. "Continue with Google". */
  button?: string;
  /** Whether the mocked provider calls the email verified. */
  verified?: boolean;
  /** Whether the mocked tenant's ID token proves a second factor (`amr` lists "mfa", AIV-P1-396); on by default. */
  mfa?: boolean;
  /** Whether the mocked Google sends `hd`, as a Workspace account does (default); gmail.com addresses never get one. */
  hosted?: boolean;
  /** The sign-in page URL, e.g. one with `?next=`. */
  from?: string;
  /**
   * The name the mocked provider sends; by default the email's local part. A sign-in replaces the stored name, so a
   * person seed.ts names, whose name other specs assert while this one runs, passes that name.
   */
  name?: string;
  /** Always through the screens, never a saved session: for the specs that test sign-in itself. */
  fresh?: boolean;
};

type Saved = { cookies: Awaited<ReturnType<BrowserContext['cookies']>>; landed: string };
/** One screen sign-in per address and worker; later ones reuse its cookies (AGENTS.md 2.8). */
const saved = new Map<string, Saved>();
/** On a sign-in page of the app, or on a mocked provider (playwright.config.ts ports). */
const onSignIn = (page: Page) => /\/sign-in|\/signup|:329[89]\//.test(page.url());

/** Signs in through /sign-in and the mocked tenant, or the mocked Google (tests/e2e/mock-oidc.ts). Synthetic people only. */
export async function signIn(page: Page, options: SignInOptions = {}) {
  const { email = 'alex@example.com', verified = true, from = '/sign-in' } = options;
  const button = options.button ?? 'Continue with email';
  loadHydrated(page);
  // Only the plain sign-in is saved, the recruiter's or the candidate's (`from` with no `next`): any other option
  // changes what the provider says, which is what its test checks.
  const plain = Object.keys(options).every((key) => ['email', 'name', 'from'].includes(key)) && !from.includes('?');
  const key = plain ? `${from} ${email} ${options.name ?? ''}` : undefined;
  // A sign-in page a redirect already opened keeps its `next`, so that one goes through the screens too.
  const session = key === undefined || onSignIn(page) ? undefined : saved.get(key);
  if (session) {
    await page.context().addCookies(session.cookies);
    await page.goto(session.landed);
    // A session the app no longer takes (signed out everywhere, idle) signs in through the screens again.
    if (!onSignIn(page)) return;
    for (const { name } of session.cookies) await page.context().clearCookies({ name });
  }
  // Only what this sign-in sets is saved, never another person's session already in the context.
  const before = new Set((await page.context().cookies()).map((cookie) => `${cookie.domain} ${cookie.name}`));
  // Stays on a sign-in page a redirect already opened, so its `next` is kept.
  if (options.from || !page.url().includes('/sign-in')) await page.goto(from);
  const tenant = page.getByRole('heading', { name: 'Mock tenant sign-in' });
  if (button === 'Continue with email') {
    const continueButton = page.getByRole('button', { name: button, exact: true });
    await continueButton.waitFor();
    // The recruiter page asks for the email first (AIV-P1-531); the candidate page has no such field.
    const first = page.getByLabel('Email', { exact: true });
    if (await first.isVisible()) await first.fill(email);
    await continueButton.click();
    // An address with no account is sent to /signup (AIV-P1-531), whose link goes on to the same tenant page.
    const signUp = page.getByRole('link', { name: button, exact: true });
    await tenant.or(signUp).first().waitFor();
    if (await signUp.isVisible()) await signUp.click();
  } else await page.getByRole('button', { name: button, exact: true }).click();
  await expect(tenant).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(email);
  if (options.name) await page.getByLabel('Name', { exact: true }).fill(options.name);
  if (!verified) await page.getByLabel('Email verified').uncheck();
  if (options.hosted === false) await page.getByLabel('Google sends hd').uncheck();
  if (options.mfa === false) await page.getByLabel('Second factor').uncheck();
  // The mocked Google plays the same page; its "Sign in with Google" marks the method.
  const tenantButton = button === 'Continue with Google' ? 'Sign in with Google' : 'Continue';
  await page.getByRole('button', { name: tenantButton }).click();
  if (key === undefined) return;
  // A sign-in that never leaves the sign-in pages (a refusal) is not saved.
  const landed = await page
    .waitForURL(() => !onSignIn(page), { timeout: 15_000 })
    .then(
      () => true,
      () => false,
    );
  if (!landed) return;
  const cookies = (await page.context().cookies()).filter((cookie) => !before.has(`${cookie.domain} ${cookie.name}`));
  saved.set(key, { cookies, landed: new URL(page.url()).pathname });
}

const SESSION = '__Host-credalent-session';

/** The recruiter session token's payload, read with the e2e-only secret. */
export async function readSession(context: BrowserContext) {
  const token = (await context.cookies()).find((c) => c.name === SESSION)?.value ?? '';
  const payload = await decode({ token, secret: e2eAuthSecret, salt: SESSION });
  if (!payload) throw new Error('no session');
  return payload;
}

/**
 * Re-seals the recruiter session token with `changes` (AIV-P1-398), as if the app had issued it earlier: the server's
 * clock cannot be moved from the browser.
 */
export async function resealSession(
  context: BrowserContext,
  baseURL: string,
  changes: Record<string, number | boolean>,
) {
  const token = { ...(await readSession(context)), ...changes };
  const value = await encode({ token, secret: e2eAuthSecret, salt: SESSION, maxAge: 30 * 24 * 60 * 60 });
  // The cookie as the app set it, with the new value: a __Host- cookie takes no Domain, so it is not rebuilt from a URL.
  const current = (await context.cookies(baseURL)).find((c) => c.name === SESSION);
  if (!current) throw new Error('no session cookie');
  await context.addCookies([{ ...current, value }]);
}

/** A synthetic address no run has used, so a reused database starts it with no account and no application. */
export const newAddress = (name: string) => `${name}.${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;

/** From a signed-out candidate sign-up page: the mocked tenant's page, then the full name and kind of work. */
export async function completeCandidateSignUp(page: Page, fullName: string, email: string) {
  await page.getByRole('button', { name: 'Create free account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mock tenant sign-in' })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill(fullName);
  await choose(page.getByLabel('What kind of work do you do?'), { label: 'AI and LLM engineering' });
  await page.getByRole('button', { name: 'Create free account' }).click();
}

/** The console's "opened" marker cookie (AIV-P2-035, openConsole.ts). */
export const OPENED_COOKIE = '__Host-credalent-ops-opened';

/**
 * Signs an operator in and waits on the console home until it has recorded its opening (AIV-P2-035). That server action
 * sets a cookie, and a cookie set by a server action re-renders the page: on the page under test the re-render could
 * show a row written after the page loaded, or swallow a link pressed meanwhile. With the cookie set, later pages in
 * the session write nothing and do not re-render.
 */
export async function signInOperator(page: Page, email: string) {
  await signIn(page, { email });
  await expect(page).toHaveURL(/\/ops$/);
  await expect.poll(async () => (await page.context().cookies()).some((c) => c.name === OPENED_COOKIE)).toBe(true);
}

const signedIn =
  (options: SignInOptions) =>
  async ({ page, baseURL }: { page: Page; baseURL: string | undefined }, use: (page: Page) => Promise<void>) => {
    await signIn(page, options);
    // Back from the mocked tenant and past the sign-in page, so a test can act at once.
    await page.waitForURL((url) => url.origin === new URL(baseURL ?? '').origin && !url.pathname.includes('sign-in'));
    await use(page);
  };

/**
 * AP, who runs the seeded workspace "Demo" (seed.ts, personas.md), signed in on the test's own `page`, through the
 * screens: the consent page it is for asks for a recent sign-in, which a saved session is not.
 */
export const test = base.extend<{ recruiter: Page }>({
  recruiter: signedIn({ email: 'ap@example.com', fresh: true }),
});
