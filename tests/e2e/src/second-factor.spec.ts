import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { choose } from './choose.ts';

// AIV-P1-396 (ADR-012 point 10): the console and admin settings need a second factor that the tenant's ID token proves
// (`amr` lists "mfa"), or a Google sign-in, which counts as one (amended 9 Dec 2026); the mocked tenant's "Second
// factor" box plays the tenant's MFA policy (tests/e2e/mock-oidc.ts).
// Synthetic people only (docs/00-product/personas.md): Alex is admin of "Demo Hiring Co". Who is refused without a second
// factor, and what the session tells a browser, are unit tests (operator.test.ts, workspace.test.ts, auth.test.ts).

const SETTINGS_COPY =
  'Settings needs a second factor. Sign in with Google or with your password and a second factor to continue.';

// ADR-012 point 10, amended 9 Dec 2026: a Google sign-in counts as the second factor for admin settings too.
// SAFETY: mutation check: set mfaAt back to null for Google in the jwt callback -> this test failed (mfa_required)
test('Scenario: An admin without a second factor steps up with Google and invites a member', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com', mfa: false });
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/app/settings/members');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings needs a second factor' })).toBeVisible();
  await page.getByRole('link', { name: 'Sign in with a second factor' }).click();
  await expect(page.getByRole('alert').filter({ hasText: SETTINGS_COPY })).toBeVisible();
  await signIn(page, { email: 'alex@example.com', name: 'Alex Recruiter', button: 'Continue with Google' });
  // The members address redirects to its section on the settings page, so it lands there.
  await expect(page).toHaveURL('/app/settings#members');
  await expect(page.getByRole('heading', { level: 2, name: 'Members and roles' })).toBeVisible();
  await expectAccessible(page);
  const dialog = page.getByRole('dialog', { name: 'Invite member' });
  await expect(async () => {
    await page.getByRole('button', { name: 'Invite member' }).click();
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await dialog.getByLabel('Email').fill('new.recruiter@example.com');
  await choose(dialog.getByLabel('Role', { exact: true }), { label: 'Recruiter' });
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(/^Invitation sent to new\.recruiter@example\.com\./)).toBeVisible();
});

test('Scenario: Parallel recruiter and candidate sign-ins do not collide', async ({ context }) => {
  const recruiter = await context.newPage();
  const candidate = await context.newPage();
  // Both flows reach the mocked tenant before either comes back, so each one's state, PKCE and nonce cookies are set.
  for (const [page, from] of [
    [recruiter, '/sign-in'],
    [candidate, '/candidates/sign-in'],
  ] as const) {
    await page.goto(from);
    if (from === '/sign-in') await page.getByLabel('Email', { exact: true }).fill('alex@example.com');
    await page.getByRole('button', { name: 'Continue with email', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mock tenant sign-in' })).toBeVisible();
  }
  const names = (await context.cookies()).map((c) => c.name);
  expect(names).toEqual(
    expect.arrayContaining(['__Secure-credalent-flow-recruiter.state', '__Secure-credalent-flow-candidate.state']),
  );
  for (const [page, email] of [
    [candidate, 'sara@example.com'],
    [recruiter, 'alex@example.com'],
  ] as const) {
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Continue' }).click();
  }
  await expect(candidate).toHaveURL(/\/candidates\/me$/);
  await expect(recruiter).toHaveURL(/\/app$/);
});
