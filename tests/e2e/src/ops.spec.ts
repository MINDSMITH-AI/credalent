import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { OPENED_COOKIE, signIn } from './auth.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P2-035 (ADR-012): the operator console at /ops. playwright.config.ts sets PLATFORM_OPERATOR_EMAILS to
// "pia.platform@example.com,Theo.Platform@example.com" (the Background); the fail-closed app is ops.unconfigured.spec.ts.
// Synthetic people only (docs/00-product/personas.md).

const PIA = 'pia.platform@example.com';
const cookie = async (context: BrowserContext, name: string) => (await context.cookies()).find((c) => c.name === name);

async function expectConsole(page: Page) {
  // AIV-P1-390 (D-24): the heading is the page's own name, not the sidebar's; the operator is named once, in the sidebar.
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await expect(page.getByText('Signed in as a Credalent operator.')).toHaveCount(0);
  await expect(page).toHaveTitle('Credalent operations');
}

async function expectRefused(page: Page) {
  const response = await page.goto('/ops');
  expect(response?.status()).toBe(403);
  await expect(page.getByRole('heading', { level: 1, name: 'You do not have access to this' })).toBeVisible();
  // No console data in the response: not the heading, the sections, the title or the operator line.
  const html = (await response?.text()) ?? '';
  expect(html).not.toMatch(/Credalent operations|Signed in as a Credalent operator|Coming soon/);
}

test('Scenario: An operator opens the console', async ({ page, context }) => {
  await signIn(page, { email: PIA });
  const response = await page.goto('/ops');
  expect(response?.status()).toBe(200);
  await expectConsole(page);
  await expect(page.getByRole('navigation', { name: 'Operations' })).toContainText('Workspaces');
  // AIV-P2-052: who is acting: her name (the mock tenant names her "pia.platform") and her email, above Sign out;
  // never a list of operators (Theo is not shown), and never in the title or the URL.
  const nav = page.getByRole('navigation', { name: 'Operations' });
  await expect(nav).toContainText('Platform admin');
  await expect(nav).toContainText('pia.platform');
  await expect(nav).toContainText(PIA);
  await expect(nav).not.toContainText(/theo\.platform/i);
  await expect(page).not.toHaveTitle(/example\.com/);
  expect(page.url()).not.toContain('example.com');
  // The server action recorded "ops.console_opened" and marked this session with her opaque user id (no email).
  await expect.poll(async () => (await cookie(context, OPENED_COOKIE))?.value).toMatch(/^[0-9a-f-]{36}$/);
  expect(await cookie(context, OPENED_COOKIE)).toMatchObject({ httpOnly: true, secure: true, path: '/' });
});

// AIV-P2-058: where an operator lands. Pia is listed and belongs to no workspace (seed.ts).
// SAFETY: mutation check: removed the isPlatformOperator redirect from the /app layout -> both "lands on the console"
// tests, "opens /app goes to the console" and "Being an operator grants nothing" failed (create-workspace page)
test('Scenario: An operator signing in from the sign-in page lands on the console', async ({ page }) => {
  await signIn(page, { email: PIA });
  await expect(page).toHaveURL(/\/ops$/);
  await expectConsole(page);
});

// ADR-012 point 10, amended 9 Dec 2026: a Google sign-in counts as the second factor, so a listed operator gets in.
// Theo takes the Google case: the unverified-email scenario below needs Pia's Google method to be new.
test('Scenario: An operator signed in with Google opens the console', async ({ page }) => {
  await signIn(page, { email: 'theo.platform@example.com', button: 'Continue with Google' });
  await expect(page).toHaveURL(/\/ops$/);
  await expectConsole(page);
  await expectAccessibleInBothThemes(page);
});

// The list still decides: Alex, admin of "Demo Hiring Co" and not an operator, gets the ordinary 403 after Google.
test('Scenario: A Google sign-in is no way into the console for someone not on the list', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com', name: 'Alex Recruiter', button: 'Continue with Google' });
  await expectRefused(page);
  await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toBeVisible();
  await expectAccessibleInBothThemes(page);
});

test('Scenario: An operator with no workspace who opens /app goes to the console', async ({ page }) => {
  await signIn(page, { email: PIA });
  await page.goto('/app');
  await expect(page).toHaveURL(/\/ops$/);
  await expect(page.getByRole('heading', { name: 'Create workspace' })).toHaveCount(0);
});

test('Scenario: A recruiter who is not an operator still lands on My desk', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com' });
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
});

test('Scenario: Email matching ignores case', async ({ page }) => {
  // Listed as "Theo.Platform@example.com"; he signs in as "theo.platform@example.com".
  await signIn(page, { email: 'theo.platform@example.com' });
  await page.goto('/ops');
  await expectConsole(page);
});

// SAFETY: mutation check: removed `await platformOperator()` from the /ops layout and page -> this test failed (200)
for (const email of ['alex@example.com', 'huda@example.com', 'sara@example.com']) {
  test(`Scenario Outline: Everyone else is refused on the server (${email})`, async ({ page }) => {
    // Alex is admin of "Demo Hiring Co"; Huda and Sara (a candidate who also signs in on the recruiter side) are only
    // ever invited, so they have no workspace and are not told to ask a workspace admin (AIV-P1-346).
    await signIn(page, { email });
    await expectRefused(page);
    const member = email === 'alex@example.com';
    await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toHaveCount(
      member ? 1 : 0,
    );
    await expect(page.getByText('Sign in with an account that has access.')).toHaveCount(member ? 0 : 1);
  });
}

test('Scenario Outline: Everyone else is refused: a candidate session alone never opens the console', async ({
  page,
}) => {
  await page.goto('/candidates/sign-in');
  await page.getByRole('button', { name: 'Continue with email', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('sara@example.com');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/candidates\/me$/);
  await page.goto('/ops');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fops$/);
  await expect(page.getByText('Credalent operations')).toHaveCount(0);
});

test('Scenario: Not signed in', async ({ page }) => {
  await page.goto('/ops');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fops$/);
  await signIn(page, { email: PIA });
  await expect(page).toHaveURL(/\/ops$/);
  await expectConsole(page);
});

test('Scenario: An unverified email never makes an operator', async ({ page }) => {
  // A method the identity module has not seen, with email_verified false: no user and no session (ADR-009 point 4).
  await signIn(page, { email: PIA, button: 'Continue with Google', verified: false });
  await expect(page.getByRole('alert').filter({ hasText: 'Verify your email to continue.' })).toBeVisible();
  await page.goto('/ops');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fops$/);
});

test('Scenario: Being an operator grants nothing inside workspaces', async ({ page }) => {
  await signIn(page, { email: PIA });
  // No recruiter page opens for her: with no workspace the recruiter layout sends her to the console (AIV-P2-058).
  // Recruiter server actions refuse a user with no workspace in inActiveWorkspace (addJob.test.ts, workspace.test.ts).
  for (const path of ['/app', '/app/jobs']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/ops$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toHaveCount(0);
  }
});

test('Scenario: No operator email reaches URLs', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await page.goto('/ops');
  await signIn(page, { email: PIA });
  await expectConsole(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await signIn(page, { email: 'alex@example.com' });
  await expectRefused(page);
  expect(urls.length).toBeGreaterThan(0);
  expect(urls.filter((url) => /pia\.platform|example\.com/i.test(decodeURIComponent(url)))).toEqual([]);
});

test('the keyboard path: skip link to the page, the theme, then Overview, Workspaces, Approvals, Competency library, Audit log, Scoring quality and Sign out', async ({
  page,
}) => {
  await signIn(page, { email: PIA });
  await page.goto('/ops');
  await expectConsole(page);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main#content')).toBeFocused();
  await page.goto('/ops');
  await expectConsole(page);
  // The shared shell: the bar's theme switch comes first, then the sidebar's logo link, then its sections.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Switch to dark theme' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Overview', exact: true })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Overview', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Workspaces', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Approvals', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Moderation', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Competency library', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Audit log', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Scoring quality', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in/);
  // Signing out also ended the console's once-per-session marker.
  expect(await cookie(page.context(), OPENED_COOKIE)).toBeUndefined();
});

for (const theme of themes) {
  test(`axe passes on the console and its 403 page (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: PIA });
    await page.goto('/ops');
    await expectConsole(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    await context.clearCookies({ name: '__Host-credalent-session' });
    await signIn(page, { email: 'alex@example.com' });
    await expectRefused(page);
    await expectAccessible(page);
  });
}
