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

type Gutters = { left: number; right: number; headerLeft: number | undefined; scrolls: boolean; wide: string[] };

/** The space around `main`'s content: its padding, its left edge to the sidebar's right edge, its right edge to the window's. */
const measure = (page: Page) =>
  page.evaluate((): Gutters => {
    const main = document.querySelector('main#content');
    if (!main) throw new Error('no main#content');
    const box = main.getBoundingClientRect();
    const style = getComputedStyle(main);
    const sidebar = document.querySelector('nav[aria-label="Primary"], nav[aria-label="Operations"]');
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
      // Visible paragraphs wider than 72ch in their own font (or 48rem, the widest max-w class used for text).
      wide: [...main.querySelectorAll('p')].flatMap((p) => {
        const rect = p.getBoundingClientRect();
        if (rect.width === 0) return [];
        const probe = document.createElement('span');
        probe.style.cssText = 'position:absolute;visibility:hidden;width:72ch';
        p.append(probe);
        const limit = Math.max(probe.getBoundingClientRect().width, 768);
        probe.remove();
        return rect.width > limit + 1 ? [`${Math.round(rect.width)}px > ${Math.round(limit)}px: ${p.className}`] : [];
      }),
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
    expect(g.wide, `${path} paragraphs wider than their line length at ${width}`).toEqual([]);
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
    ['Members', '/app/settings/members'],
    ['Interview rounds', '/app/settings/rounds'],
    ['Add a job', '/app/jobs/new'],
  ] as const)
    test(`Scenario: equal small gutters on ${name}`, ({ page }) => expectGutters(page, path));

  // The job's tabs and a candidate's profile; links come from the pages, whatever the seed's ids.
  for (const tab of ['', '/rubric', '/evidence', '/calibrate', '/candidates', '/import', '/interviews', '/pack'])
    test(`Scenario: equal small gutters on a job${tab ? `, ${tab.slice(1)}` : ''}`, async ({ page }) => {
      await page.goto('/app/jobs');
      const href = await page.getByRole('link', { name: 'Senior AI Engineer' }).first().getAttribute('href');
      await expectGutters(page, `${/^\/app\/jobs\/[^/?#]+/.exec(href ?? '')?.[0]}${tab}`);
    });

  test('Scenario: equal small gutters on a candidate', async ({ page }) => {
    await page.goto('/app/candidates');
    const href = await page.getByRole('link', { name: 'Sara Al Qahtani' }).first().getAttribute('href');
    expect(href).toBeTruthy();
    await expectGutters(page, href ?? '');
  });

  // The base-layer rule caps a plain paragraph, and a max-w utility on a paragraph still wins over it.
  test('Scenario: a max-w class beats the paragraph rule', async ({ page }) => {
    await page.goto('/app/jobs');
    const limits = await page.evaluate(() => {
      const main = document.querySelector('main#content');
      const make = (cls: string) => {
        const p = document.createElement('p');
        p.className = cls;
        main?.append(p);
        return getComputedStyle(p).maxWidth;
      };
      return [make(''), make('max-w-none'), make('max-w-3xl')];
    });
    expect(limits[0]).not.toBe('none');
    expect(limits[1]).toBe('none');
    expect(limits[2]).toBe('768px');
  });

  // The ranking chart keeps a readable size on a wide screen, start-aligned, instead of filling the page.
  test('Scenario: the ranking chart keeps a readable size at 2560 px', async ({ page }) => {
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
