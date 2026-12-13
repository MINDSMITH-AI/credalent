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
  await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible();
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
