import { decode } from '@auth/core/jwt';
import { expect, test, type BrowserContext } from '@playwright/test';
import { e2eAuthSecret } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P0-009 J0 smoke and AIV-P1-002 J1 step: recruiter sign-in against a mocked OIDC provider standing in for the
// External ID tenant.
// "/desk" in the ticket is My desk at /app; "/jobs" is /app/jobs.

const desk = async (page: import('@playwright/test').Page) => {
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
};

// SAFETY: mutation check: pointed the proxy matcher at /nowhere instead of /app/:path* -> this test failed
test('Scenario: Protected pages need a session', async ({ page }) => {
  await page.goto('/app/jobs');
  await expect(page).toHaveURL(/\/sign-in\?/);
  expect(new URL(page.url()).searchParams.get('next')).toBe('/app/jobs');
});

test('signing in from a protected page returns to it', async ({ page }) => {
  await page.goto('/app/jobs');
  await signIn(page);
  await expect(page).toHaveURL(/\/app\/jobs$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
});

test('Scenario: Email and password sign-in lands on My desk', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com' });
  await desk(page);
});

// The sign-in page's "Create workspace" link is prefetched; on Azure dev a prefetch that landed after the form was
// sent replaced the sign-in's state cookie and the callback failed (OAUTH_INVALID_RESPONSE).
// SAFETY: mutation check: removed the 204 answer from the /signup route and the two prefetch assertions here -> the
// sign-in ended on /sign-in?error=… instead of My desk, for each header
for (const headers of [
  { 'sec-fetch-mode': 'cors' },
  { 'sec-fetch-mode': 'navigate', 'sec-purpose': 'prefetch;prerender' },
])
  test(`a prefetch of /signup while at the tenant does not break the sign-in (${Object.keys(headers).at(-1)})`, async ({
    page,
    context,
  }) => {
    await page.goto('/sign-in');
    await page.getByLabel('Email', { exact: true }).fill('alex@example.com');
    await page.getByRole('button', { name: 'Continue with email', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mock tenant sign-in' })).toBeVisible();
    const prefetch = await context.request.get('/signup/start', { headers, maxRedirects: 0 });
    expect(prefetch.status()).toBe(204);
    expect(prefetch.headers()['set-cookie']).toBeUndefined();
    await page.getByLabel('Email', { exact: true }).fill('alex@example.com');
    await page.getByRole('button', { name: 'Continue' }).click();
    await desk(page);
  });

// Email one-time code and Microsoft accounts are not offered: email with password on the tenant and Google directly
// (owner decision on #241, AIV-P0-928; docs/runbooks/recruiter-sign-in.md).
// SAFETY: mutation check: sent "Continue with Google" to the tenant (signIn('entra')) in startSignIn -> this test failed
test('Scenario: On a shared computer Google always shows the account chooser', async ({ page }) => {
  await page.goto('/sign-in');
  const authorize = page.waitForRequest((request) => new URL(request.url()).pathname === '/authorize');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  const url = new URL((await authorize).url());
  // Straight to Google, never the tenant, asking which account every time, and with no login_hint.
  expect(url.origin).toBe('http://localhost:3298');
  expect(url.searchParams.get('prompt')).toBe('select_account');
  expect(url.searchParams.has('login_hint')).toBe(false);
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('');
});

const newAddress = (name: string) => `${name}.${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;
const noWorkspace = (page: import('@playwright/test').Page) =>
  expect(page.getByRole('heading', { level: 1, name: 'Create workspace' })).toBeVisible();

test('Scenario: First-time Google sign-in creates the user, and a returning one is the same user', async ({
  page,
  context,
}) => {
  const email = newAddress('nadia.freelance');
  await signIn(page, { email, button: 'Continue with Google' });
  await noWorkspace(page);
  const first = await sessionToken(context);
  expect(first.sub).toBeTruthy();
  await context.clearCookies();
  await signIn(page, { email, button: 'Continue with Google' });
  await noWorkspace(page);
  expect((await sessionToken(context)).sub).toBe(first.sub);
});

// Google's issuer is not trusted without email_verified true (the mocked Google sends it), so this is the real path.
test('Scenario: The same verified email by email and password and by Google is one user', async ({ page, context }) => {
  const email = newAddress('mira.recruiter');
  await signIn(page, { email });
  await noWorkspace(page);
  const byPassword = await sessionToken(context);
  await context.clearCookies();
  await signIn(page, { email, button: 'Continue with Google' });
  await noWorkspace(page);
  expect((await sessionToken(context)).sub).toBe(byPassword.sub);
});

test('Scenario: A refused sign-in adds nothing (explicit email_verified false)', async ({ page, context }) => {
  await signIn(page, { email: 'omar.agency@example.com' });
  await desk(page);
  await context.clearCookies();
  await signIn(page, { email: 'omar.agency@example.com', button: 'Continue with Google', verified: false });
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByRole('alert').filter({ hasText: 'Verify your email to continue.' })).toBeVisible();
  await page.goto('/app');
  await expect(page).toHaveURL(/\/sign-in/);
});

// SAFETY: mutation check: hd check removed from trustedEmail -> this test failed
test('Scenario: Google on a company domain without hd is not trusted, and adds no method', async ({
  page,
  context,
}) => {
  const email = newAddress('rhea.recruiter');
  await signIn(page, { email });
  await noWorkspace(page);
  const byPassword = await sessionToken(context);
  await context.clearCookies();
  await signIn(page, { email, button: 'Continue with Google', hosted: false });
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(
    page.getByRole('alert').filter({ hasText: 'We could not confirm this email. Use the sign-in you used before.' }),
  ).toBeVisible();
  await page.goto('/app');
  await expect(page).toHaveURL(/\/sign-in/);
  // The user is untouched: signing in the first way again is still the same user.
  await signIn(page, { email });
  await noWorkspace(page);
  expect((await sessionToken(context)).sub).toBe(byPassword.sub);
});

// SAFETY: mutation check: replaced safeNext's final /app check with `!path.startsWith('//')` -> the /jobs
// row failed
for (const next of ['https://evil.example', '//evil.example', '/jobs']) {
  test(`Scenario Outline: Return-to refuses anything outside the recruiter app (${next})`, async ({ page }) => {
    await signIn(page, { from: `/sign-in?next=${encodeURIComponent(next)}` });
    await desk(page);
  });
}

// The session token's own expiry, read with the e2e-only secret: the cookie lives 30 days either way.
async function sessionToken(context: BrowserContext) {
  const salt = '__Host-credalent-session';
  const token = (await context.cookies()).find((c) => c.name === salt)?.value ?? '';
  const payload = await decode({ token, secret: e2eAuthSecret, salt });
  // The session's length from sign-in: every re-issue keeps the sign-in time (AIV-P2-060).
  const signedInAt = typeof payload?.['signedInAt'] === 'number' ? payload['signedInAt'] : 0;
  return { sub: payload?.sub, exp: payload?.exp ?? 0, lifetime: (payload?.exp ?? 0) - signedInAt };
}

// SAFETY: mutation check: read the remember cookie under another name in auth.ts's NextAuth(request) -> the ticked row
// failed
for (const [choice, ticked, length] of [
  ['ticked', true, 30 * 24 * 60 * 60],
  ['unticked', false, 8 * 60 * 60],
] as const) {
  test(`Scenario Outline: Session length follows "Keep me signed in" (${choice})`, async ({ page, context }) => {
    await page.goto('/sign-in');
    await page.getByRole('checkbox', { name: 'Keep me signed in' }).setChecked(ticked);
    await signIn(page);
    await desk(page);
    const first = await sessionToken(context);
    // Within a second here and below: the encode clock may tick between computing the max age and stamping the token.
    expect(Math.abs(first.lifetime - length)).toBeLessThanOrEqual(1);
    // The next request re-issues the token, which keeps its end: 30 days or 8 hours after sign-in (AIV-P2-060).
    await page.goto('/app/jobs');
    await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
    const reissued = await sessionToken(context);
    expect(Math.abs(reissued.exp - first.exp)).toBeLessThanOrEqual(1);
  });
}

// SAFETY: mutation check: removed the rememberCookie(false) line from the /signup route -> this test failed
test('a sign-up right after a kept sign-in and sign-out gets the 8-hour session', async ({ page, context }) => {
  await page.goto('/sign-in');
  await page.getByRole('checkbox', { name: 'Keep me signed in' }).check();
  await signIn(page);
  await desk(page);
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto('/signup/start');
  await page.getByLabel('Email', { exact: true }).fill(`nadia+kept-${Date.now()}@example.com`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/app$/);
  expect(Math.abs((await sessionToken(context)).lifetime - 8 * 60 * 60)).toBeLessThanOrEqual(1);
});

test('Scenario: Sign out', async ({ page, context }) => {
  await signIn(page);
  await desk(page);
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeVisible();
  expect((await context.cookies()).find((c) => c.name === '__Host-credalent-session')).toBeUndefined();
  await page.goto('/app');
  await expect(page).toHaveURL(/\/sign-in\?/);
  // The tenant's own session outlives ours: the next sign-in must make the tenant ask again (shared computer).
  // SAFETY: mutation check: dropped `prompt: 'login'` from authorizationParams -> this test failed
  const authorize = page.waitForRequest((request) => new URL(request.url()).pathname === '/authorize');
  await page.getByLabel('Email', { exact: true }).fill('alex@example.com');
  await page.getByRole('button', { name: 'Continue with email', exact: true }).click();
  expect(new URL((await authorize).url()).searchParams.get('prompt')).toBe('login');
});

test('Scenario: The session lives only in a secure cookie', async ({ page, context }) => {
  await signIn(page);
  await desk(page);
  const session = (await context.cookies()).find((c) => c.name === '__Host-credalent-session');
  expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toMatch(/alex|@example\.com|eyJ|token/i);
});

test('the sign-in form works from the keyboard', async ({ page }) => {
  await page.goto('/sign-in');
  await expectAccessible(page);
  for (const control of [
    // The skip link on every page first (AIV-P1-346).
    page.getByRole('link', { name: 'Skip to content' }),
    page.getByRole('link', { name: 'Credalent' }),
    page.getByRole('textbox', { name: 'Email', exact: true }),
    page.getByRole('checkbox', { name: 'Keep me signed in' }),
    page.getByRole('button', { name: 'Continue with email', exact: true }),
    page.getByRole('button', { name: 'Continue with Google' }),
    page.getByRole('link', { name: 'Create a workspace' }),
  ]) {
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
  }
  await page.getByRole('checkbox', { name: 'Keep me signed in' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('checkbox', { name: 'Keep me signed in' })).toBeChecked();
  await page.getByLabel('Email', { exact: true }).fill('alex@example.com');
  await page.getByRole('button', { name: 'Continue with email', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Mock tenant sign-in' })).toBeVisible();
});

// AIV-P1-531: the first step is the email; an address with no account goes straight to creating a workspace.
test('Scenario: an email with no account goes to the create-workspace page', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email', { exact: true }).fill(`nobody.${Date.now()}@example.com`);
  await page.getByRole('button', { name: 'Continue with email', exact: true }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Create your workspace' })).toBeVisible();
});
