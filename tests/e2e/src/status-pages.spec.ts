import { expect, test } from '@playwright/test';
import { expectAccessible } from './gallery.ts';

// AIV-P1-346: a dead token link answers 404 with neutral copy. The invalid invitation and the 401 JSON are unit tests
// (app/publicPages.test.tsx, app/api/files/[id]/link/route.test.ts).
const DEAD = 'A'.repeat(43);

test('Scenario: a link that does not work returns 404 with neutral copy', async ({ page }) => {
  const response = await page.goto(`/r/${DEAD}`);
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'This link does not work' })).toBeVisible();
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
  // No token in the page text or the title, and no word about whether the link ever existed.
  expect(await page.title()).not.toContain(DEAD);
  const text = await page.locator('body').innerText();
  expect(text).not.toContain(DEAD);
  expect(text).not.toMatch(/expired|revoked|never existed/i);
  await expectAccessible(page);
});
