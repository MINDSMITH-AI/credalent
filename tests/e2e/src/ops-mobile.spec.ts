import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-359, AIV-P1-335: the operator console on a phone and on a desktop. It is the shared shell: a top bar, a 240 px
// sidebar and, under 768 px, the navigation behind a labelled "Menu" button. Synthetic people only.
// SAFETY: mutation check: removed `await platformOperator()` from the /ops layout and page -> the 403 test failed.

const PIA = 'pia.platform@example.com';

for (const theme of themes) {
  test(`at 390 px the sidebar is behind Menu, the heading is above the fold and the list is cards (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, { email: PIA });
    await page.goto('/ops');
    const nav = page.getByRole('navigation', { name: 'Operations' });
    await expect(nav).toBeHidden();
    const heading = page.getByRole('heading', { level: 1, name: 'Overview' });
    const box = await heading.boundingBox();
    expect(box?.y).toBeLessThan(120);
    await expectAccessible(page);

    // The labelled Menu button opens the navigation; Tab stays inside it; Escape closes it and returns focus.
    const menu = page.getByRole('button', { name: 'Open menu' });
    await expect(menu).toHaveText('Menu');
    await menu.click();
    await expect(nav).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Overview', exact: true })).toBeFocused();
    await expectAccessible(page);
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      expect(
        await page.evaluate(() => !!document.querySelector('main#content')?.contains(document.activeElement)),
      ).toBe(false);
    }
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();

    // Workspaces are cards: name first, labelled lines, nothing scrolls sideways.
    await page.goto('/ops/workspaces');
    await expect(page.getByRole('heading', { level: 1, name: 'Workspaces' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Workspaces' })).toHaveCount(0);
    const cards = page.locator('li[data-card]');
    await expect(cards.first()).toContainText('Status');
    await expect(cards.first()).toContainText('AI tokens today');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expectAccessible(page);
  });

  test(`at 1280 px the sidebar is always there, 240 px wide, and the list is a table (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, { email: PIA });
    await page.goto('/ops/workspaces');
    const nav = page.getByRole('navigation', { name: 'Operations' });
    await expect(nav).toBeVisible();
    expect((await nav.boundingBox())?.width).toBe(240);
    await expect(nav).toContainText('Platform admin');
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden();
    await expect(page.getByRole('table', { name: 'Workspaces' })).toBeVisible();
    await expectAccessible(page);
  });
}

test('at 390 px a non-operator gets the 403 page and no workspace name', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, { email: 'alex@example.com' });
  const response = await page.goto('/ops/workspaces');
  expect(response?.status()).toBe(403);
  expect((await response?.text()) ?? '').not.toContain('Gulf Talent Partners');
  await expect(page.getByRole('heading', { level: 1, name: 'You do not have access to this' })).toBeVisible();
});
