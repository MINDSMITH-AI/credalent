import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-358: the recruiter shell on a phone. The profile header and the step bar are in profile-actions.spec.ts and
// job-header.spec.ts; the scrolling tabs and the Actions menu stand alone in gallery.spec.ts.
test.beforeEach(({ page }) => signIn(page));

for (const theme of themes) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ context }) => {
      await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    });

    test('Scenario: The top bar is one row of at most 56 px on a phone', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/app');
      const header = page.getByRole('banner');
      const menu = header.getByRole('button', { name: 'Open menu' });
      const search = header.getByRole('button', { name: 'Search jobs and candidates' });
      const avatar = header.getByRole('link', { name: /^Your account/ });
      const logo = header.getByRole('link', { name: 'Credalent' });
      for (const part of [menu, logo, search, avatar]) await expect(part).toBeVisible();
      await expect(menu).toContainText('Menu');
      // One row: the bar is no taller than 56 px and its parts share a line.
      expect((await header.boundingBox())?.height).toBeLessThanOrEqual(56);
      const middles = await Promise.all(
        [menu, logo, search, avatar].map(async (part) => {
          const box = await part.boundingBox();
          return Math.round((box?.y ?? 0) + (box?.height ?? 0) / 2);
        }),
      );
      expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(2);
      await expectAccessible(page);
    });

    test('Scenario: Menu opens the navigation and the bar controls; search opens search; both by keyboard', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/app');
      // Its name follows its state: "Open menu", then "Close menu".
      const menu = page.getByRole('banner').getByRole('button', { name: /^(Open|Close) menu$/ });
      // Hidden under the bar until the menu opens, then reachable.
      const toDark = page.getByRole('button', { name: /^Switch to (dark|light) theme$/ });
      await expect(toDark).toBeHidden();
      await expect(async () => {
        await menu.focus();
        await page.keyboard.press('Enter');
        await expect(menu).toHaveAttribute('aria-expanded', 'true', { timeout: 500 });
      }).toPass();
      await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
      await expect(toDark).toBeVisible();
      await expectAccessible(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('navigation', { name: 'Primary' })).toBeHidden();
      await expect(page.getByRole('banner').getByRole('button', { name: 'Close menu' })).toHaveCount(0);

      const search = page.getByRole('banner').getByRole('button', { name: 'Search jobs and candidates' });
      await expect(async () => {
        await search.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible({ timeout: 500 });
      }).toPass();
    });

    test('Scenario: Desktop is unchanged: no Menu, no phone logo, the search field shows its words', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto('/app');
      const header = page.getByRole('banner');
      await expect(header.getByRole('button', { name: 'Open menu' })).toBeHidden();
      await expect(header.getByRole('link', { name: 'Credalent' })).toBeHidden();
      await expect(header.getByRole('button', { name: 'Search jobs and candidates' })).toContainText(
        'Search jobs and candidates',
      );
      await expect(header.getByRole('button', { name: /^Switch to (dark|light) theme$/ })).toBeVisible();
    });

    test('Scenario: At 200 percent zoom nothing is cut off the page', async ({ page }) => {
      await page.setViewportSize({ width: 195, height: 400 });
      await page.goto('/app');
      // The message names what sticks out (tag, first classes, right edge), so a failure says what to fix.
      const { fits, past } = await page.evaluate(() => ({
        fits: document.documentElement.scrollWidth <= window.innerWidth,
        past: [...document.querySelectorAll('body *')]
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
          .slice(0, 12)
          .map(
            (el) =>
              `${el.tagName.toLowerCase()} ${[...el.classList].slice(0, 4).join('.')} → ${Math.round(el.getBoundingClientRect().right)}px`,
          ),
      }));
      expect(fits, `wider than 195px:\n${past.join('\n')}`).toBe(true);
    });
  });
}
