import type { Page } from '@playwright/test';
import { mainOrigin } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, tabTo } from './gallery.ts';
import { sendToYoussef } from './portalRequest.ts';

// AIV-P1-694: one header, heading scale, toolbar, table, overlay and frame across the recruiter app, as AP sees "Demo"
// (seed.ts). Synthetic cast only (personas.md). The dark theme's axe pass is dark-sweep.spec.ts.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
/** Every job tab the step bar and the header serve. */
const TABS = [
  '',
  'rubric',
  'description',
  'import',
  'evidence',
  'candidates',
  'compare',
  'interviews',
  'message',
  'pack',
  'import/sheet',
  'calibrate',
];
// shortcut: the two pack pages (packs/[packId], its preview) are not walked here: AP's seed has no pack; they draw
// the same JobHeader as every tab above. Add them when the seed makes a pack.

let job = '';
let request = '';

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  ({ requestId: request } = await sendToYoussef());
  const page = await browser.newPage({ baseURL: mainOrigin });
  await signIn(page, { email: 'ap@example.com' });
  await page.waitForURL(/\/app/);
  await page.goto('/app/jobs');
  job = `/app/jobs/${
    UUID.exec(
      (await page
        .getByRole('link', { name: /Senior AI Engineer/ })
        .first()
        .getAttribute('href')) ?? '',
    )?.[0] ?? ''
  }`;
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  await page.waitForURL(/\/app/);
});

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('Scenario: Job header is the same on every tab: badges beside the words, 44 px targets, equal step cards', async ({
  page,
}) => {
  const tabs = [...TABS, `requests/${request}/preview`];
  test.setTimeout(tabs.length * 15_000);
  for (const tab of tabs) {
    await page.goto(tab ? `${job}/${tab}` : job);
    // The actions row (Add CVs on the step pages but Add CVs itself, then the job's own actions; none on Message): the
    // innermost block holding both ends of it.
    const actions = page
      .getByRole('main')
      .locator('div')
      .filter({ has: page.getByRole('button', { name: 'Apply link and visibility' }) })
      .filter({ has: page.getByRole('button', { name: 'Close job' }) })
      .last();
    await expect(actions).toBeVisible();
    // The actions row holds icon buttons only: the rubric state is in the line under the title.
    await expect(actions).not.toContainText('Approved');
    expect(
      (await page.getByRole('button', { name: 'Change hiring owner' }).boundingBox())?.height,
    ).toBeGreaterThanOrEqual(44);
    if (tab === 'description')
      expect(
        (await page.getByRole('button', { name: 'Edit', exact: true }).boundingBox())?.height,
      ).toBeGreaterThanOrEqual(44);
    const heights = await page
      .getByRole('navigation', { name: 'Stages of this job' })
      .locator('ol > li > a')
      .evaluateAll((links) => [...new Set(links.map((a) => Math.round(a.getBoundingClientRect().height)))]);
    expect(heights, `step card heights on ${tab || 'overview'}`).toHaveLength(1);
  }
});

test('Scenario: One H1 per page; a step heading is 20 px and every H2 is larger than an H3', async ({ page }) => {
  for (const path of [
    `${job}/candidates`,
    `${job}/compare`,
    `${job}/message`,
    `${job}/pack`,
    `${job}/requests/${request}/preview`,
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const sizes = (selector: string) =>
      page.locator(selector).evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
    const [h1 = 0] = await sizes('main h1');
    const h2s = await sizes('main h2');
    const h3s = await sizes('main h3');
    // The step's own heading, the first H2 under the job's H1, is text-section (DESIGN.md).
    expect(h2s[0], path).toBe(20);
    for (const size of h2s) expect(size, path).toBeLessThan(h1);
    for (const size of h3s) expect(size, path).toBeLessThan(Math.min(...h2s));
  }
});

test.describe('at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('Scenario: Table rows stack and no page scrolls sideways', async ({ page }) => {
    test.setTimeout(120_000);
    for (const path of [
      '/app',
      '/app/jobs',
      '/app/candidates',
      '/app/interviews?show=list',
      '/app/inbox',
      '/app/packs',
      `${job}/candidates`,
      `${job}/interviews`,
      `${job}/evidence`,
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await noSidewaysScroll(page), path).toBeLessThanOrEqual(1);
    }
    // Below 768 px a stacked DataTable is cards, not a table.
    for (const [path, caption] of [
      [`${job}/candidates`, 'Ranked candidates'],
      ['/app/candidates', 'Candidates in a live process'],
      ['/app/interviews?show=list', 'Interviews'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('table', { name: caption }), path).toHaveCount(0);
    }
  });

  test('Scenario: Overlays fit the viewport: the Apply link panel scrolls inside the screen', async ({ page }) => {
    await page.goto(`${job}/rubric`);
    await page.getByRole('button', { name: 'Apply link and visibility' }).click();
    const panel = page.getByRole('dialog', { name: 'Apply link' });
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(box?.y).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(844);
  });
});

test.describe('at 200% zoom', () => {
  // A 1280 x 800 window at 200%: half the CSS pixels at twice the density.
  test.use({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 });

  test('Scenario: Floating parts do not cover content: the Agent bar suggestion clears its close button', async ({
    page,
  }) => {
    await page.goto('/app/candidates');
    expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(1);
    const close = await page.getByRole('button', { name: 'Hide the assistant strip' }).boundingBox();
    const suggestion = await page.getByRole('button', { name: 'Who has been waiting longest?' }).boundingBox();
    if (!close || !suggestion) throw new Error('the Agent bar is not shown');
    const overlaps =
      suggestion.x < close.x + close.width &&
      close.x < suggestion.x + suggestion.width &&
      suggestion.y < close.y + close.height &&
      close.y < suggestion.y + suggestion.height;
    expect(overlaps).toBe(false);
  });
});

test('Scenario: Focus is visible and whole: a toolbar select rings its whole control', async ({ page }) => {
  await page.goto('/app/candidates');
  const select = page.getByRole('combobox', { name: 'Job' });
  await tabTo(page, select);
  const ring = await select.evaluate((el) => getComputedStyle(el.closest('span.relative') ?? el).outlineWidth);
  expect(ring).toBe('3px');
});

test('Scenario: the reworked lists pass axe in light (dark: dark-sweep.spec.ts)', async ({ page }) => {
  test.setTimeout(90_000);
  for (const path of [`${job}/candidates`, '/app/candidates', '/app/interviews?show=list', `${job}/evidence`]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectAccessible(page);
  }
});
