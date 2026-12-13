import { expect, test } from '@playwright/test';
import { expectAccessible } from './gallery.ts';

// AIV-P1-346: dead links answer 404 with neutral copy on every surface. Signed out only: the 403 and 401 pages with a
// session are proven by the specs that reach them (refused actions, workspace-switcher.spec.ts) and the unit tests.
const DEAD = 'A'.repeat(43);
const dead = [`/r/${DEAD}`, `/i/${DEAD}`, `/share/${DEAD}`];

for (const link of dead)
  test(`Scenario Outline: ${link.slice(0, 3)} a link that does not work returns 404 with neutral copy`, async ({
    page,
  }) => {
    const response = await page.goto(link);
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
