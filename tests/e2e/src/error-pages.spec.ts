import { expect, test } from '@playwright/test';
import { expectAccessible } from './gallery.ts';

// AIV-P1-095: the root 404 page, signed out: a real 404 that shows no path. The error pages are app/error.test.tsx.
test('Scenario: An unknown address shows a proper 404', async ({ page }) => {
  const response = await page.goto('/no-such-page');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('no-such-page');
  await expectAccessible(page);
});
