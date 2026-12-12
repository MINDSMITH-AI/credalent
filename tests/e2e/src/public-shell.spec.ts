import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-334 (one logo, header, footer) and AIV-P1-355 (the theme follows the system; a footer switch). Signed out only.
test.use({ reducedMotion: 'reduce' });

const bg = { light: '#f4f7fc', dark: '#0b1226' } as const;
const pages = ['/', '/candidates'] as const;
const htmlBg = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').toLowerCase());
const themeCookie = (page: Page) =>
  page
    .context()
    .cookies()
    .then((all) => all.find((c) => c.name === 'theme'));

for (const system of themes) {
  test(`Scenario Outline: no cookie follows the system (${system})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: system });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
    expect(await htmlBg(page)).toBe(bg[system]);
    await context.close();
  });
}

test('Scenario: an explicit choice wins over the system', async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: 'dark' });
  await context.addCookies([{ name: 'theme', value: 'light', url: 'http://localhost:3200' }]);
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await htmlBg(page)).toBe(bg.light);
  await context.close();
});

test('Scenario: the footer switch changes the page at once, keeps the choice, and System clears it', async ({
  page,
}) => {
  await page.goto('/candidates');
  const choose = page.getByRole('contentinfo').getByLabel('Theme');
  await expect(async () => {
    await choose.selectOption('Dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark', { timeout: 500 });
  }).toPass();
  await expect.poll(() => themeCookie(page)).toMatchObject({ value: 'dark' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(choose).toHaveValue('dark');
  await choose.focus();
  await choose.selectOption('System');
  await expect.poll(() => themeCookie(page)).toBeUndefined();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
  await expect(choose).toHaveValue('system');
});

for (const path of pages) {
  test(`Scenario: one logo, header and footer on ${path}`, async ({ page }) => {
    await page.goto(path);
    const header = page.getByRole('banner');
    await expect(header.getByRole('link', { name: /Credalent/ }).first()).toBeVisible();
    await expect(header.locator('svg[aria-hidden="true"]').first()).toBeVisible();
    // The suffix lockup belongs to the candidate site alone.
    await expect(header.getByText('for candidates', { exact: true })).toHaveCount(path === '/candidates' ? 1 : 0);
    const footer = page.getByRole('contentinfo');
    await expect(footer).toContainText(`© ${new Date().getUTCFullYear()} Credalent`);
    await expect(footer).toContainText('Data stays in the UAE');
    for (const name of ['Privacy', 'Terms', 'Contact']) await expect(footer.getByRole('link', { name })).toBeVisible();
    await expect(footer).not.toContainText('Paying never changes');
  });

  for (const theme of themes) {
    test(`axe passes on ${path} with the footer switch (${theme})`, async ({ page, context }) => {
      await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectAccessible(page);
    });
  }
}

test('Scenario: the footer switch is reachable by keyboard', async ({ page }) => {
  await page.goto('/');
  const choose = page.getByRole('contentinfo').getByLabel('Theme');
  await choose.scrollIntoViewIfNeeded();
  await choose.focus();
  await expect(choose).toBeFocused();
  await expect(choose.getByRole('option', { selected: true })).toHaveText('System');
});
