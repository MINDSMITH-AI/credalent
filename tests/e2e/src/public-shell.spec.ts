import { expect, test } from '@playwright/test';
import { expectAccessible } from './gallery.ts';
import { choose, nativeOf } from './choose.ts';

// AIV-P1-355 (a footer theme switch that keeps the choice). Signed out only.
const themeCookie = (page: import('@playwright/test').Page) =>
  page
    .context()
    .cookies()
    .then((all) => all.find((c) => c.name === 'theme'));

test('Scenario: the footer switch changes the page at once, keeps the choice, and System clears it', async ({
  page,
}) => {
  await page.goto('/candidates');
  await expectAccessible(page);
  const theme = page.getByRole('contentinfo').getByLabel('Theme');
  await expect(async () => {
    await choose(theme, 'Dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark', { timeout: 500 });
  }).toPass();
  await expect.poll(() => themeCookie(page)).toMatchObject({ value: 'dark' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(nativeOf(theme)).toHaveValue('dark');
  await theme.focus();
  await choose(theme, 'System');
  await expect.poll(() => themeCookie(page)).toBeUndefined();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
  await expect(nativeOf(theme)).toHaveValue('system');
});
