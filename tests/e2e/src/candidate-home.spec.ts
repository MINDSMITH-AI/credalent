import { expect, test } from '@playwright/test';
import { expectAccessible } from './gallery.ts';

// AIV-P3-003, journey J5 step 2: the candidate home page over the jobs published by seed.ts, signed out.

test('searching from the hero opens the jobs list filtered by the words', async ({ page }) => {
  await page.goto('/candidates');
  await expect(page.getByRole('region', { name: 'New this week' }).getByRole('heading', { level: 3 })).toHaveCount(3);
  await expectAccessible(page);
  await page.getByRole('searchbox', { name: 'Search jobs' }).fill('AI');
  await page.getByRole('button', { name: 'Find jobs' }).click();
  await expect(page).toHaveURL(/\/jobs\?q=AI$/);
  await expect(page.getByRole('searchbox', { name: 'Search jobs' })).toHaveValue('AI');
  await expect(page.getByRole('listitem').getByRole('heading', { level: 2 })).toContainText(['Senior AI Engineer']);
});
