import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { css, expectAccessible, themes } from './gallery.ts';

// AIV-P1-059 J1 step 0: from the home page through the (mocked) External ID sign-up to the no-workspace page.

const noWorkspace = async (page: Page) => {
  await expect(page.getByRole('heading', { level: 1, name: 'Create your workspace' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create your workspace' })).toBeVisible();
};

for (const theme of themes) {
  // SAFETY: mutation check: sent login_hint=nadia@example.com in SIGN_UP_PARAMS -> the URL check failed
  test(`Scenario: A visitor goes from the home page to the workspace form, with no personal data in a URL (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    const urls: string[] = [];
    page.on('request', (request) => {
      if (request.isNavigationRequest()) urls.push(decodeURIComponent(request.url()));
    });
    await page.goto('/');
    await page.getByRole('link', { name: 'Create your workspace' }).first().click();
    // AIV-P1-349: the branded page, then its button starts the flow.
    await expect(page.getByRole('heading', { level: 1, name: 'Create your workspace' })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('link', { name: 'Continue with email' }).click();
    await expect(page.getByRole('heading', { name: 'Mock tenant sign-in' })).toBeVisible();
    await expect(page.getByText('Prompt: create', { exact: true })).toBeVisible();
    await page.getByLabel('Email', { exact: true }).fill(`nadia+signup-${theme}-${Date.now()}@example.com`);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(/\/app$/);
    await noWorkspace(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    expect(urls.length).toBeGreaterThan(2);
    for (const url of urls) expect(url).not.toMatch(/nadia|example\.com/i);
  });

  test(`"Create your workspace" and "Sign in" are links reached by keyboard with a focus ring (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await page.goto('/');
    const header = page.getByRole('banner');
    for (const [name, href] of [
      ['Sign in', '/sign-in'],
      ['Create workspace', '/signup'],
    ] as const) {
      const link = header.getByRole('link', { name, exact: true });
      await expect(link).toHaveAttribute('href', href);
      for (let i = 0; i < 12 && !(await link.evaluate((el) => el === document.activeElement)); i++)
        await page.keyboard.press('Tab');
      await expect(link).toBeFocused();
      expect(await css(link, 'outline-style')).toBe('solid');
    }
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Create your workspace' })).toBeVisible();
  });
}

// Scenario "Sign in on the home page opens Sign in" is website.spec.ts "Calls to action".

// Scenario "Sign-in not configured": signUpRedirect sends /signup here (signIn.test.ts); the e2e server always has a
// tenant, so this checks the page it lands on.
test('the not-set-up page shows its message, not an error page', async ({ page }) => {
  await page.goto('/sign-in?error=unavailable');
  await expect(page.getByRole('alert').filter({ hasText: 'Sign-in is not available here.' })).toBeVisible();
});

// AIV-P1-262: /signup keeps the sign-in page's next (safeNext), so a consent in progress survives sign-up; the consent
// row itself is oauth.spec.ts. Anything off the site lands on the desk.
// SAFETY: mutation check: read `next` in /signup without safeNext -> this test failed (it left for evil.credalent.example)
test('Scenario Outline: "Create a workspace" keeps the sign-in page\'s next, and only a safe one', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com', name: 'Ayesha Perera' });
  for (const [next, landing] of [
    ['/app/jobs/new', /\/app\/jobs\/new$/],
    ['https://evil.credalent.example/oauth/consent', /localhost:\d+\/app$/],
    ['//evil.credalent.example/oauth/consent', /localhost:\d+\/app$/],
  ] as const) {
    await page.goto(`/signup?next=${encodeURIComponent(next)}`);
    await expect(page, next).toHaveURL(landing);
  }
});

test('Scenario Outline: A signed-in user not in any workspace opening /signup sees the create form', async ({
  page,
}) => {
  await signIn(page, { email: `nadia+signed-in-${Date.now()}@example.com` });
  await noWorkspace(page);
  await page.goto('/signup');
  await expect(page).toHaveURL(/\/app$/);
  await noWorkspace(page);
});

// The shell does not render the workspace name; Alex's only workspace is "Demo Hiring Co" (seed.ts), and the synthetic
// workspace tag shows the desk opened inside it.
test('Scenario Outline: An admin of "Demo Hiring Co" opening /signup sees My desk', async ({ page }) => {
  await signIn(page);
  await page.goto('/signup');
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)$/ })).toBeVisible();
  await expect(page.getByText('Synthetic demo data', { exact: true })).toBeVisible();
});

// AIV-P1-349: viewing /signup never starts the flow, so it writes no sign-in cookie (only /signup/start does).
// SAFETY: mutation check: called signIn('entra') in the /signup page render -> this test failed
test('Scenario: Opening /signup sets no sign-in cookie, says what happens next and has a 48 px button', async ({
  page,
  context,
}) => {
  await page.goto('/signup');
  expect(await context.cookies()).toEqual([]);
  await expect(page.getByText("Next, you'll enter your password on our secure sign-in page.")).toBeVisible();
  expect((await page.getByRole('link', { name: 'Continue with email' }).boundingBox())?.height).toBe(48);
});

test('Scenario: At phone width the sign-up button is on the first screen, with no sideways scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/signup');
  const button = await page.getByRole('link', { name: 'Continue with email' }).boundingBox();
  expect((button?.y ?? 9999) + (button?.height ?? 0)).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
