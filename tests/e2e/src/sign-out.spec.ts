import { expect, test } from '@playwright/test';
import { mainOrigin } from '../playwright.config.ts';
import { signIn } from './auth.ts';

// AIV-P1-399: sign-out ends the whole sign-in on a shared computer. The mocked tenant (tests/e2e/mock-oidc.ts, port 3299)
// plays External ID's end_session_endpoint; the mocked Google (port 3298) has none, as Google has none. Synthetic people
// only.

const SESSION = '__Host-credalent-session';
const signOut = (page: import('@playwright/test').Page) =>
  page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Sign out' }).click();

test('Scenario: Sign-out ends the tenant session', async ({ page, context }) => {
  await signIn(page, { fresh: true });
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
  await page.goto('/app');
  await expect(page).toHaveURL(/\/sign-in\?/);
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
