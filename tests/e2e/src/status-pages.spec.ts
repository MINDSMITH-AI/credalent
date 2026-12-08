import { expect, test } from '@playwright/test';
import { signIn, signInOperator } from './auth.ts';
import { expectAccessible, focusInView, tab, themes } from './gallery.ts';

// AIV-P1-346: branded 4xx pages on every surface, real statuses for dead links, a skip link on every page.
// Signed out only: the 403 and 401 pages with a session are proven by the specs that reach them (refused actions,
// workspace-switcher.spec.ts) and the unit tests.
const DEAD = 'A'.repeat(43);
const dead = [`/r/${DEAD}`, `/i/${DEAD}`, `/share/${DEAD}`];

for (const theme of themes) {
  test.describe(theme, () => {
    test.beforeEach(async ({ context }) => {
      await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    });

    for (const link of dead)
      test(`Scenario Outline: ${link.slice(0, 3)} a link that does not work returns 404 with neutral copy (${theme})`, async ({
        page,
      }) => {
        const response = await page.goto(link);
        expect(response?.status()).toBe(404);
        await expect(page.getByRole('heading', { level: 1, name: 'This link does not work' })).toBeVisible();
        await expect(
          page.getByRole('main').getByText(/Ask the (person|recruiter) who sent it for a new link\./),
        ).toBeVisible();
        await expect(page.getByRole('main').locator('svg')).toBeVisible();
        await expect(page.getByRole('contentinfo')).toContainText('Credalent');
        await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
        await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
        // No token in the page text or the title, and no word about whether the link ever existed.
        expect(await page.title()).not.toContain(DEAD);
        const text = await page.locator('body').innerText();
        expect(text).not.toContain(DEAD);
        expect(text).not.toMatch(/expired|revoked|never existed/i);
        await expectAccessible(page);
      });

    test(`Scenario: A candidate's 404 offers Browse jobs inside the candidate site (${theme})`, async ({ page }) => {
      const response = await page.goto('/candidates/nowhere');
      expect(response?.status()).toBe(404);
      await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeVisible();
      await expect(page.getByText('404', { exact: true })).toBeVisible();
      await expect(page.getByRole('main').getByRole('link', { name: 'Browse jobs' })).toHaveAttribute('href', '/jobs');
      await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
      await expectAccessible(page);
    });
  });
}

test('Scenario Outline: A signed-in recruiter and an operator each get their own 404 action', async ({
  page,
  context,
}) => {
  await signIn(page, { email: 'alex@example.com' });
  expect((await page.goto('/no-such-page'))?.status()).toBe(404);
  await expect(page.getByRole('main').getByRole('link', { name: 'Go to your desk' })).toHaveAttribute('href', '/app');
  await context.clearCookies();
  await signInOperator(page, 'pia.platform@example.com');
  expect((await page.goto('/ops/no-such-page'))?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Go to overview' })).toHaveAttribute('href', '/ops');
  await expectAccessible(page);
});

test('a dead link page fits a 390 px viewport and its actions stay reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/r/${DEAD}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.getByRole('contentinfo')).toBeInViewport();
});

test('Scenario: Every page has a skip link that moves focus to main', async ({ page }) => {
  // /signup goes to the provider; its page after sign-in is create-workspace.spec.ts's keyboard path.
  for (const path of ['/sign-in', '/no-such-page', '/no-access', `/r/${DEAD}`, `/i/${DEAD}`, '/invite?token=nope']) {
    await page.goto(path);
    await tab(page);
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip, path).toBeFocused();
    expect(await focusInView(page)).toBe('visible');
    await page.keyboard.press('Enter');
    await expect(page.locator('main#content'), path).toBeFocused();
  }
});

test('Scenario: An invalid invitation says so in the tab and offers a next step', async ({ page }) => {
  await page.goto('/invite?token=nope');
  await expect(page).toHaveTitle('Invitation not valid · Credalent');
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
  await expect(page.getByRole('link', { name: 'Go to Credalent' })).toHaveAttribute('href', '/');
  await expectAccessible(page);
});

test('Scenario: A route handler without a session answers 401 JSON', async ({ request }) => {
  const response = await request.get('/api/files/0190d4a2-0000-7000-8000-0000000000f1/link', { maxRedirects: 0 });
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual({ error: 'unauthorized' });
});
