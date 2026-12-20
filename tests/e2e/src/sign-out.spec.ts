import { expect, test } from '@playwright/test';
import { mainOrigin } from '../playwright.config.ts';
import { signIn } from './auth.ts';

// AIV-P1-399: sign-out ends the whole sign-in on a shared computer, and "Keep me signed in" unticked leaves no dated
// cookie. The mocked tenant (tests/e2e/mock-oidc.ts, port 3299) plays External ID's end_session_endpoint; the mocked
// Google (port 3298) has none, as Google has none. Synthetic people only.

const SESSION = '__Host-credalent-session';
const signOut = (page: import('@playwright/test').Page) =>
  page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Sign out' }).click();

for (const [choice, ticked] of [
  ['unticked', false],
  ['ticked', true],
] as const)
  test(`Scenario: Keep me signed in ${choice} gives ${ticked ? 'a 30-day' : 'a session'} cookie`, async ({
    page,
    context,
  }) => {
    await page.goto('/sign-in');
    await page.getByRole('checkbox', { name: 'Keep me signed in' }).setChecked(ticked);
    await signIn(page);
    await expect(page).toHaveURL(/\/app$/);
    // The proxy re-issues the cookie on the next page too; it keeps the same kind.
    await page.goto('/app/jobs');
    const cookie = (await context.cookies()).find((c) => c.name === SESSION);
    if (ticked) expect((cookie?.expires ?? 0) - Date.now() / 1000).toBeGreaterThan(29 * 24 * 60 * 60);
    // Playwright reports a cookie with no Expires or Max-Age as -1: it ends with the browser.
    else expect(cookie?.expires).toBe(-1);
  });

test('Scenario: Sign-out ends the tenant session', async ({ page, context }) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/app$/);
  const logout = page.waitForRequest((request) => request.url().startsWith('http://localhost:3299/logout'));
  await signOut(page);
  const url = new URL((await logout).url());
  expect(url.searchParams.get('client_id')).toBe('credalent-e2e');
  expect(url.searchParams.get('post_logout_redirect_uri')).toBe(`${mainOrigin}/sign-in`);
  // AIV-P1-701: the account is named by the tenant's opaque hint, so it does not ask which one.
  expect(url.searchParams.get('logout_hint')).toBe('synthetic-logout-hint');
  // No ID token or personal data in the address.
  expect(url.searchParams.has('id_token_hint')).toBe(false);
  expect(decodeURIComponent(url.href)).not.toMatch(/example\.com|eyJ/);
  await expect(page).toHaveURL(/\/sign-in$/);
  expect((await context.cookies()).find((c) => c.name === SESSION)).toBeUndefined();
});

test('Scenario: Sign out everywhere ends the tenant session too, naming the account', async ({ page }) => {
  await signIn(page);
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/app/account');
  const logout = page.waitForRequest((request) => request.url().startsWith('http://localhost:3299/logout'));
  await page.getByRole('button', { name: 'Sign out everywhere' }).click();
  expect(new URL((await logout).url()).searchParams.get('logout_hint')).toBe('synthetic-logout-hint');
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('Scenario: Google asks for a fresh sign-in', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com', button: 'Continue with Google' });
  await expect(page).not.toHaveURL(/\/sign-in/);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('/app');
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  // Google has no end_session_endpoint: the tenant's is not called for a Google session.
  expect(requests.filter((url) => url.includes('/logout'))).toEqual([]);
  const authorize = page.waitForRequest((request) => new URL(request.url()).pathname === '/authorize');
  await page.getByRole('button', { name: 'Continue with Google', exact: true }).click();
  expect(new URL((await authorize).url()).searchParams.get('max_age')).toBe('0');
});
