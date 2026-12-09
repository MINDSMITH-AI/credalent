import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { themes } from './gallery.ts';

// AIV-P1-292 Scenario Outline: The sidebar fills the height. At 1440 by 900, scrolled to the bottom of a long page, the
// nav stays in view to the viewport's bottom, and the sidebar's panel runs the length of the page, so the page
// background never shows under it (a full-page capture included). Alex Recruiter (Demo Hiring Co) opens Settings and
// Add a job; AP opens Sara Al Qahtani's profile from the Senior AI Engineer ranking (seed.ts, personas.md).
// mutation check: removed the sidebar's full-height panel in AppShell -> all six failed (no panel to the page bottom)

const AP = 'ap@example.com';

async function expectFullHeight(page: Page) {
  const primary = page.getByRole('navigation', { name: 'Primary' });
  await expect(primary).toBeVisible();
  // Long enough to scroll, whatever the page holds today.
  await page.addStyleTag({ content: 'main#content { min-height: 2400px }' });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const box = await primary.boundingBox();
  expect(box && Math.round(box.y + box.height)).toBe(900);
  const panelBottom = await primary.evaluate((sidebar) => {
    const panel = sidebar.previousElementSibling;
    return panel instanceof HTMLElement &&
      getComputedStyle(panel).backgroundColor === getComputedStyle(sidebar).backgroundColor
      ? Math.round(panel.getBoundingClientRect().bottom + window.scrollY)
      : 0;
  });
  expect(panelBottom).toBe(await page.evaluate(() => document.documentElement.scrollHeight));
}

for (const theme of themes) {
  test.describe(theme, () => {
    test.beforeEach(async ({ page, context, baseURL }) => {
      await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    for (const [page_, path] of [
      ['Settings', '/app/settings'],
      ['Add a job', '/app/jobs/new'],
    ] as const) {
      test(`the sidebar panel reaches the bottom on ${page_}`, async ({ page }) => {
        await signIn(page);
        await page.goto(path);
        await expectFullHeight(page);
      });
    }

    test('the sidebar panel reaches the bottom on a candidate profile', async ({ page }) => {
      await signIn(page, { email: AP });
      await page.goto('/app/jobs');
      await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
      await page
        .getByRole('table', { name: 'Ranked candidates' })
        .getByRole('link', { name: 'Sara Al Qahtani', exact: true })
        .click();
      await expect(page).toHaveURL(/\/app\/candidates\/[0-9a-f-]{36}/);
      await expectFullHeight(page);
    });
  });
}
