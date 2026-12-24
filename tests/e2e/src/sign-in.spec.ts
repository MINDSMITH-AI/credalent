import { decode } from '@auth/core/jwt';
import { expect, test, type BrowserContext } from '@playwright/test';
import { e2eAuthSecret } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P0-009 J0 smoke and AIV-P1-002 J1 step: recruiter sign-in against a mocked OIDC provider standing in for the
// External ID tenant. Who is trusted, what each button starts and where a sign-in may return are unit and integration
// tests (server/auth.test.ts, startSignIn.test.ts, signIn.test.ts, identity.test.ts).
// "/desk" in the ticket is My desk at /app; "/jobs" is /app/jobs.

const desk = async (page: import('@playwright/test').Page) => {
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
};

test('signing in from a protected page returns to it, and the session lives only in a secure cookie', async ({
  page,
  context,
}) => {
  await page.goto('/app/jobs');
  await expect(page).toHaveURL(/\/sign-in\?/);
  await expectAccessible(page);
  await signIn(page, { fresh: true });
  await expect(page).toHaveURL(/\/app\/jobs$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
  const session = (await context.cookies()).find((c) => c.name === '__Host-credalent-session');
  expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toMatch(/alex|@example\.com|eyJ|token/i);
});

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
    await signIn(page, { fresh: true });
    await desk(page);
    const first = await sessionToken(context);
    // Within a second here and below: the encode clock may tick between computing the max age and stamping the token.
    expect(Math.abs(first.lifetime - length)).toBeLessThanOrEqual(1);
    // The next request re-issues the token, which keeps its end: 30 days or 8 hours after sign-in (AIV-P2-060).
    await page.goto('/app/jobs');
    await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
    const reissued = await sessionToken(context);
    expect(Math.abs(reissued.exp - first.exp)).toBeLessThanOrEqual(1);
    // AIV-P1-399: the cookie itself is dated only when ticked; Playwright reports one that ends with the browser as -1.
    const cookie = (await context.cookies()).find((c) => c.name === '__Host-credalent-session');
    if (ticked) expect((cookie?.expires ?? 0) - Date.now() / 1000).toBeGreaterThan(29 * 24 * 60 * 60);
    else expect(cookie?.expires).toBe(-1);
  });
}
