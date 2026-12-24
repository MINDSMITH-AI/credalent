import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './gallery.ts';

// AIV-P1-059 J1 step 0: from the home page through the (mocked) External ID sign-up to the no-workspace page. A safe
// `next`, a signed-in visitor and "viewing /signup starts nothing" are unit tests (app/signup).

const noWorkspace = async (page: Page) => {
  await expect(page.getByRole('heading', { level: 1, name: 'Create workspace' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create workspace' })).toBeVisible();
};

// SAFETY: mutation check: sent login_hint=nadia@example.com in SIGN_UP_PARAMS -> the URL check failed
test('Scenario: A visitor goes from the home page to the workspace form, with no personal data in a URL', async ({
  page,
}) => {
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
  await page.getByLabel('Email', { exact: true }).fill(`nadia+signup-${Date.now()}@example.com`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await noWorkspace(page);
  expect(urls.length).toBeGreaterThan(2);
  for (const url of urls) expect(url).not.toMatch(/nadia|example\.com/i);
});
