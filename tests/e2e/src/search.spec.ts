import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-049: the top-bar search. AP's workspace "Demo" has the seeded jobs and the Senior AI Engineer applicants
// (seed.ts); Nadia's workspace has no jobs. Evidence by meaning: AIV-P1-162.
const AP = 'ap@example.com';

/** Opens the palette with "/" from the page, as the Gherkin "Keyboard use" does, and types the query. */
async function search(page: Page, query: string) {
  // A key pressed before the page hydrates is lost; the palette's box shows once "/" is handled.
  await expect(async () => {
    await page.locator('body').press('/');
    await expect(page.getByRole('searchbox', { name: 'Search jobs and candidates' })).toBeVisible({ timeout: 1000 });
  }).toPass();
  // Focus is in the box after "/": the keystrokes go wherever focus is.
  await page.keyboard.type(query);
  await expect(page.getByRole('searchbox', { name: 'Search jobs and candidates' })).toHaveValue(query);
  return page.getByRole('dialog', { name: 'Search' });
}

test('Scenario: Find a candidate: "Sara" lists Sara Al Qahtani once, with her job, and opens her profile', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app');
  const palette = await search(page, 'Sara');
  expect((await palette.boundingBox())?.width).toBe(768); // the one dialog width (AIV-P1-308)
  const sara = palette.getByRole('link', { name: 'Sara Al Qahtani · Senior AI Engineer' });
  await expect(sara).toHaveCount(1);
  await expect(sara).toHaveAttribute('href', /^\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/);
  await sara.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani' })).toBeVisible();
});

test('Scenario: Keyboard use: "/", "QA", Enter opens QA Automation Engineer', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app');
  const palette = await search(page, 'QA');
  await expect(palette.getByRole('link', { name: 'QA Automation Engineer' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'QA Automation Engineer' })).toBeVisible();
});

test('Scenario: No results', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app');
  const palette = await search(page, 'zzzz');
  await expect(palette.getByText('Nothing found for zzzz')).toBeVisible();
  await expect(palette.getByRole('link')).toHaveCount(0);
});

// Workspace isolation is the contracts' (RLS and the repository filter, ADR-005); this proves it on the real database.
test('Scenario: Workspace isolation: another workspace never finds Sara', async ({ page }) => {
  await signIn(page, { email: 'nadia@example.com' });
  await page.goto('/app');
  const palette = await search(page, 'Sara');
  await expect(palette.getByText('Nothing found for Sara')).toBeVisible();
});

// AIV-P1-162: evidence by meaning. The seed indexes the Demo workspace's evidence as the worker would, with the fake
// model the app searches with: one dimension per word and per word's first four letters (packages/ai providers.ts).
test('Scenario: Find evidence by meaning: "evaluation harness" finds llm-eval-harness, marked, and opens its card by keyboard', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app');
  const palette = await search(page, 'evaluation harness');
  // Its source label, its own excerpt and its provenance tag.
  const result = palette
    .getByRole('region', { name: 'Evidence' })
    .getByRole('link', { name: /^Sara Al Qahtani · llm-eval-/ });
  await expect(result).toContainText('authored 412 of 460 commits');
  await expect(result.locator('mark')).toHaveText('matches your search harness');
  await expect(result).toContainText('Confirmed by a second source');
  // The count is announced, and only opaque ids reach the link.
  await expect(palette.locator('output')).toHaveText(/^\d+ results?$/);
  const href = await result.getAttribute('href');
  expect(href).toMatch(/^\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+#evidence-[0-9a-f-]+$/);
  // Keyboard: Tab from the box reaches the result (results are plain links), Enter opens it.
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(result).toBeFocused({ timeout: 200 });
  }).toPass();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani' })).toBeVisible();
  await expect(page.locator(':focus')).toHaveAttribute('id', href?.split('#')[1] ?? '');
});

// "cut cost", not the ticket's "cost reduction": the fake model matches words, and Youssef's claim says "cut cost".
// The integration test (evidence-search.test.ts) finds "cost reduction" against "Reduced cost per request".
test('Scenario: A claim is labelled a claim: "cut cost" finds a CV claim with its Claim tag', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app');
  const palette = await search(page, 'cut cost');
  const claim = palette.getByRole('link', { name: /^Youssef Aziz · CV/ });
  // "cut" and "cost" are marked, each with the highlighter's hidden label before it.
  await expect(claim.locator('mark')).toHaveText(['matches your search cut', 'matches your search cost']);
  await expect(claim).toContainText('per request by 40%.');
  await expect(claim).toContainText('Claim, not yet shown in work');
});

test('Scenario Outline: Evidence results only from jobs the member can see: an interviewer granted no job finds nothing', async ({
  page,
}) => {
  await signIn(page, { email: 'noor.panel@example.com' });
  await page.goto('/app');
  const palette = await search(page, 'evaluation harness');
  await expect(palette.getByText('Nothing found for evaluation harness')).toBeVisible();
});

test('Scenario: The query never travels in the URL', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await signIn(page, { email: AP });
  await page.goto('/app');
  const palette = await search(page, 'Sara');
  await expect(palette.getByRole('link', { name: 'Sara Al Qahtani · Senior AI Engineer' })).toBeVisible();
  expect(urls.filter((url) => url.includes('Sara'))).toEqual([]);
  expect(page.url()).not.toContain('Sara');
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain('Sara');
});

for (const theme of themes) {
  test(`axe passes on the search palette with results (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: AP });
    await page.goto('/app');
    const palette = await search(page, 'a');
    await expect(palette.getByRole('heading', { name: 'Candidates' })).toBeVisible();
    await expectAccessible(page);
    // AIV-P1-162: the Evidence group, its marks and provenance tags.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('evaluation harness');
    await expect(palette.getByRole('heading', { name: 'Evidence' })).toBeVisible();
    await expect(palette.locator('mark').first()).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
  });
}
