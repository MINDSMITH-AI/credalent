import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';

// `/app` needs a session (AIV-P0-009) and runs in the signed-in user's active workspace (AIV-P0-010): Alex Recruiter in
// the synthetic "Demo Hiring Co" (seed.ts). Component-level shell behaviour (drawer, nav order, icons) belongs in Vitest.
test.beforeEach(({ page }) => signIn(page));

// mutation check: hard-coded data-theme="light" in the root layout -> this test failed
test('the theme persists across a reload with no flash', async ({ page, context }) => {
  await page.goto('/app');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(async () => (await context.cookies()).find((c) => c.name === 'theme')?.value).toBe('dark');
  const response = await page.reload();
  // No flash: the server's first HTML already carries the dark theme, before any script runs.
  expect(await response?.text()).toMatch(/<html[^>]*data-theme="dark"/);
  const toLight = page.getByRole('button', { name: 'Switch to light theme' });
  await expect(toLight).toBeVisible();
  // AIV-P1-497: the dark theme's toggle draws a sun; the light theme's, a moon.
  await expect(toLight.locator('[data-icon="sun"]')).toBeVisible();
});

// mutation check: pointed the skip link at #nowhere -> this test failed
test('the skip link moves focus to main', async ({ page }) => {
  await page.goto('/app');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main#content')).toBeFocused();
});

// AIV-P1-497: the browser asks for /favicon.ico on every page, so a 404 was the one console error of a whole QA run.
test('the favicon is served from the brand icon, with no console error or 404 on a page load', async ({ page }) => {
  const errors: string[] = [];
  const missing: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('response', (response) => response.status() === 404 && missing.push(new URL(response.url()).pathname));
  await page.goto('/app');
  const response = await page.request.get('/favicon.ico');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/^image\//);
  await page.waitForLoadState('networkidle');
  expect(missing).toEqual([]);
  expect(errors).toEqual([]);
});
