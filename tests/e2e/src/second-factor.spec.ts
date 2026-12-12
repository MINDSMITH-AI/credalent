import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-396 (ADR-012 point 10): the console and admin settings need a second factor that the tenant's ID token proves
// (`amr` lists "mfa"), or a Google sign-in, which counts as one (amended 9 Dec 2026); the mocked tenant's "Second
// factor" box plays the tenant's MFA policy (tests/e2e/mock-oidc.ts).
// Synthetic people only (docs/00-product/personas.md): Pia Platform is an operator, Alex is admin of "Demo Hiring Co".

const PIA = 'pia.platform@example.com';
const MFA_COPY =
  'Sign in again with Google, or with your password and a second factor, such as a code sent to your email.';

async function expectStepUp(page: Page, next: string) {
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(next)}&error=mfa_required`);
  await expect(page.getByRole('alert').filter({ hasText: MFA_COPY })).toBeVisible();
}

test('Scenario: An operator without MFA is refused the console', async ({ page }) => {
  await signIn(page, { email: PIA, from: '/sign-in?next=%2Fops', mfa: false });
  await expectStepUp(page, '/ops');
  // No /ops data in the response itself either.
  const response = await page.request.get('/ops', { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(await response.text()).not.toMatch(
    /Credalent operations|Platform admin|Overview|Signed in as a Credalent operator/,
  );
  // Signing in again with the second factor opens it.
  await signIn(page, { email: PIA });
  await expect(page).toHaveURL(/\/ops$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
});

for (const button of ['Continue with email', 'Continue with Google'])
  test(`Scenario: The browser cannot learn who is an operator (${button})`, async ({ page }) => {
    // Theo takes the Google case: ops.spec.ts needs Pia's Google method to be new.
    await signIn(page, { email: button === 'Continue with Google' ? 'theo.platform@example.com' : PIA, button });
    await expect(page).toHaveURL(/\/ops$/);
    const session = (await (await page.request.get('/api/auth/session')).json()) as Record<string, unknown>;
    expect(session).toHaveProperty('user');
    expect(session).not.toHaveProperty('operator');
    expect(JSON.stringify(session)).not.toMatch(/mfa|google|operator/i);
  });

const SETTINGS_COPY =
  'Settings needs a second factor. Sign in with Google or with your password and a second factor to continue.';

// AIV-P1-480: no redirect; Settings says why, in the app, and the sign-in carries the section back.
// /app/settings/members redirects to the section's fragment, which is where the way back lands.
for (const [path, landing] of [
  ['/app/settings', '/app/settings'],
  ['/app/settings/members', '/app/settings#members'],
] as const)
  test(`Scenario Outline: Admin actions need a fresh second factor (${path})`, async ({ page }) => {
    await signIn(page, { email: 'alex@example.com', mfa: false });
    await expect(page).toHaveURL(/\/app$/);
    // The sidebar shows the lock before anything is clicked, and names it.
    await expect(page.getByRole('link', { name: 'Settings: needs a second factor' })).toBeVisible();
    await page.goto(path);
    await expect(page).toHaveURL(landing);
    await expect(page.getByRole('heading', { level: 1, name: 'Settings needs a second factor' })).toBeVisible();
    await expectAccessibleInBothThemes(page);
    await page.getByRole('link', { name: 'Sign in with a second factor' }).click();
    await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(landing)}&error=mfa_required`);
    await expect(page.getByRole('alert').filter({ hasText: SETTINGS_COPY })).toBeVisible();
    await signIn(page, { email: 'alex@example.com' });
    await expect(page).toHaveURL(landing);
    // With a second factor there is no lock.
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Settings: needs a second factor' })).toHaveCount(0);
  });

test('Scenario: Choosing Settings explains instead of throwing me out, and Stay here keeps me in the app', async ({
  page,
}) => {
  await signIn(page, { email: 'alex@example.com', mfa: false });
  await page.getByRole('link', { name: 'Settings: needs a second factor' }).click();
  await expect(page).toHaveURL(/\/app\/settings$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Settings needs a second factor' })).toBeVisible();
  // Keyboard path: both choices are real links, reached by Tab.
  const signInLink = page.getByRole('link', { name: 'Sign in with a second factor' });
  await signInLink.focus();
  await expect(signInLink).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Stay here' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app$/);
});

// The sanitiser's own SAFETY mutation check is in signIn.test.ts (safeSettingsNext table).
test('Scenario: next cannot leave Settings', async ({ page }) => {
  await page.goto('/sign-in?next=https%3A%2F%2Fevil.example&error=mfa_required');
  await expect(page.getByRole('alert').filter({ hasText: SETTINGS_COPY })).toBeVisible();
  await signIn(page, { email: 'alex@example.com' });
  await expect(page).toHaveURL(/\/app\/settings$/);
});

// ADR-012 point 10, amended 9 Dec 2026: a Google sign-in counts as the second factor for admin settings too.
// The invite goes through the admin-only `member.invite` action, whose audit row tests/integration workspaces.test.ts
// proves; this proves a Google session reaches it.
// SAFETY: mutation check: set mfaAt back to null for Google in the jwt callback -> this test failed (mfa_required)
test('Scenario: An admin signed in with Google opens settings and invites a member', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com', name: 'Alex Recruiter', button: 'Continue with Google' });
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/app/settings/members');
  await expect(page.getByRole('heading', { level: 2, name: 'Members and roles' })).toBeVisible();
  await expectAccessibleInBothThemes(page);
  const dialog = page.getByRole('dialog', { name: 'Invite member' });
  await expect(async () => {
    await page.getByRole('button', { name: 'Invite member' }).click();
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await dialog.getByLabel('Email').fill('new.recruiter@example.com');
  await dialog.getByLabel('Role', { exact: true }).selectOption({ label: 'Recruiter' });
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(/^Invitation sent to new\.recruiter@example\.com\./)).toBeVisible();
});

// AIV-P1-398 with AIV-P1-396: "Sign out everywhere" stays within reach of an admin whose second factor is missing.
test('an admin without a second factor still reaches Sign out everywhere', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com', mfa: false });
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/app/account');
  await expect(page.getByRole('button', { name: 'Sign out everywhere' })).toBeVisible();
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

for (const theme of themes)
  test(`axe passes on the second-factor prompt (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await page.goto('/sign-in?next=%2Fops&error=mfa_required');
    await expect(page.getByRole('alert').filter({ hasText: MFA_COPY })).toBeVisible();
    await expectAccessible(page);
  });
