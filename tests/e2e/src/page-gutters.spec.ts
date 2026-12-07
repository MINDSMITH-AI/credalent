import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';

// AIV-P1-309: one small gutter, clamp(16px, 3vw, 32px), on both sides of the page and the top bar, in the recruiter app
// and the operator console. Layout only, so nothing here presses anything and no test waits for hydration. AP is
// the admin of the seeded workspace "Demo" (seed.ts), Pia a platform operator (playwright.config.ts).
const AP = 'ap@example.com';
const PIA = 'pia.platform@example.com';
const widths = [
  [390, 16],
  [1280, 32],
  [1920, 32],
  [2560, 32],
] as const;

type Gutters = { left: number; right: number; headerLeft: number | undefined; scrolls: boolean };

/** The space around `main`'s content: its padding, its left edge to the sidebar's right edge, its right edge to the window's. */
const measure = (page: Page) =>
  page.evaluate((): Gutters => {
    const main = document.querySelector('main#content');
    if (!main) throw new Error('no main#content');
    const box = main.getBoundingClientRect();
    const style = getComputedStyle(main);
    const sidebar = document.querySelector('aside, nav[aria-label="Primary"], nav[aria-label="Operations"]');
    const sideRight =
      sidebar && sidebar.getBoundingClientRect().right <= box.left ? sidebar.getBoundingClientRect().right : 0;
    const header = document.querySelector('header');
    const headerPad = header ? Number.parseFloat(getComputedStyle(header).paddingLeft) : undefined;
    return {
      left: box.left - sideRight + Number.parseFloat(style.paddingLeft),
      right: document.documentElement.clientWidth - box.right + Number.parseFloat(style.paddingRight),
      headerLeft:
        header && headerPad !== undefined ? header.getBoundingClientRect().left + headerPad - sideRight : undefined,
      scrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });

async function expectGutters(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('main#content')).toBeVisible();
  for (const [width, gutter] of widths) {
    await page.setViewportSize({ width, height: 900 });
    const g = await measure(page);
    expect(g.left, `${path} left at ${width}`).toBeCloseTo(gutter, 0);
    expect(g.right, `${path} right at ${width}`).toBeCloseTo(gutter, 0);
    // The top bar starts where the page does (the console has none).
    if (g.headerLeft !== undefined) expect(g.headerLeft, `${path} top bar at ${width}`).toBeCloseTo(gutter, 0);
    expect(g.scrolls, `${path} scrolls sideways at ${width}`).toBe(false);
  }
}

test.describe('recruiter app', () => {
  test.beforeEach(({ page }) => signIn(page, { email: AP }));

  for (const [name, path] of [
    ['My desk', '/app'],
    ['Inbox', '/app/inbox'],
    ['Jobs', '/app/jobs'],
    ['Candidates', '/app/candidates'],
    ['Interviews', '/app/interviews'],
    ['Decision packs', '/app/packs'],
    ['Value dashboard', '/app/value'],
    ['Settings', '/app/settings'],
  ] as const)
    test(`Scenario: equal small gutters on ${name}`, ({ page }) => expectGutters(page, path));

  test('Scenario: equal small gutters on a job', async ({ page }) => {
    await page.goto('/app/jobs');
    const href = await page.getByRole('link', { name: 'Senior AI Engineer' }).first().getAttribute('href');
    expect(href).toBeTruthy();
    await expectGutters(page, href ?? '');
  });

  // The ranking chart keeps a readable size on a wide screen, start-aligned, instead of filling the page.
  test('Scenario: text and charts stay readable at 2560 px', async ({ page }) => {
    await page.setViewportSize({ width: 2560, height: 900 });
    await page.goto('/app/jobs');
    const href = await page.getByRole('link', { name: 'Senior AI Engineer' }).first().getAttribute('href');
    await page.goto(href ?? '');
    const chart = page.getByRole('group', { name: /^Scatter of/ }).first();
    await expect(chart).toBeVisible();
    expect((await chart.boundingBox())?.width).toBeLessThanOrEqual(896);
  });
});

test('Scenario: the operator console matches', async ({ page }) => {
  await signIn(page, { email: PIA });
  await expect(page).toHaveURL(/\/ops$/);
  await expectGutters(page, '/ops');
});
