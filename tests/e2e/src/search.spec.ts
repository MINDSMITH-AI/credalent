import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-049: the top-bar search. AP's workspace "Demo" has the seeded jobs and the Senior AI Engineer applicants
// (seed.ts); Nadia's workspace has no jobs. Evidence by meaning: AIV-P1-162.
const AP = 'ap@example.com';

/** Opens the palette with "/" from the page, as the Gherkin "Keyboard use" does, and types the query. */
async function search(page: Page, query: string) {
  // A key pressed before the page hydrates is lost; the palette's box shows once "/" is handled.
  await expect(async () => {
    await page.locator('body').press('/');
    await expect(page.getByRole('searchbox', { name: 'Search jobs, candidates and evidence' })).toBeVisible({
      timeout: 1000,
    });
  }).toPass();
  // Focus is in the box after "/": the keystrokes go wherever focus is.
  await page.keyboard.type(query);
  await expect(page.getByRole('searchbox', { name: 'Search jobs, candidates and evidence' })).toHaveValue(query);
  return page.getByRole('dialog', { name: 'Search' });
}

test('Scenario: Find a candidate: "Sara" lists Sara Al Qahtani once, with her job, and opens her profile', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app');
  const palette = await search(page, 'Sara');
  const sara = palette.getByRole('link', { name: 'Sara Al Qahtani · Senior AI Engineer' });
  await expect(sara).toHaveCount(1);
  await expect(sara).toHaveAttribute('href', /^\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/);
  await expectAccessible(page);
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

// Workspace isolation is the contracts' (RLS and the repository filter, ADR-005); this proves it on the real database.
test('Scenario: Workspace isolation: another workspace never finds Sara', async ({ page }) => {
  await signIn(page, { email: 'nadia@example.com' });
  await page.goto('/app');
  const palette = await search(page, 'Sara');
  await expect(palette.getByText('Nothing found for “Sara”.')).toBeVisible();
});

// AIV-P1-162: evidence by meaning. The seed indexes the Demo workspace's evidence as the worker would, with the fake
// model the app searches with: one dimension per word and per word's first four letters (packages/ai providers.ts).
test('Scenario: Find evidence by meaning: "evaluation harness" finds llm-eval-harness, marked, and opens its card by keyboard', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app');
  const palette = await search(page, 'evaluation harness');
  // Its own excerpt, its source named once under it and its provenance tag.
  const result = palette
    .getByRole('region', { name: 'Evidence' })
    .getByRole('link', { name: /^Sara Al Qahtani.*llm-eval-harness/ });
  await expect(result).toContainText('authored 412 of 460 commits');
  // The query matches the source label, not the excerpt: the label is named once and nothing is marked (the highlighter
  // marks only cited words, and the label is their source).
  await expect(result).toContainText('llm-eval-harness');
  await expect(result.locator('mark')).toHaveCount(0);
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
  const claim = palette.getByRole('link', { name: /^Youssef Aziz.*CV/ });
  // A claim stays plain: the highlighter marks cited evidence, never a claim (DESIGN.md).
  await expect(claim.locator('mark')).toHaveCount(0);
  await expect(claim).toContainText('per request by 40%.');
  await expect(claim).toContainText('Claim, not yet shown in work');
});

test('Scenario Outline: Evidence results only from jobs the member can see: an interviewer granted no job finds nothing', async ({
  page,
}) => {
  await signIn(page, { email: 'noor.panel@example.com' });
  await page.goto('/app');
  const palette = await search(page, 'evaluation harness');
  await expect(palette.getByText('Nothing found for “evaluation harness”.')).toBeVisible();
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

// AIV-P1-494: the keyboard shortcuts, the hint and the relevance rule.
const box = (page: Page) => page.getByRole('searchbox', { name: 'Search jobs, candidates and evidence' });

for (const keys of ['Meta+K', 'Control+K']) {
  test(`Scenario Outline: Keyboard shortcuts open search: ${keys}`, async ({ page }) => {
    await signIn(page, { email: AP });
    await page.goto('/app');
    await expect(async () => {
      await page.locator('body').press(keys);
      await expect(box(page)).toBeFocused({ timeout: 1000 });
    }).toPass();
    await expectAccessible(page);
  });
}

test('Scenario: The shortcut is shown on the top bar search button', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app');
  const button = page.getByRole('button', { name: 'Search jobs, candidates and evidence' });
  await expect(button).toContainText('/ or ⌘K');
  await expect(button).toHaveAttribute('aria-keyshortcuts', '/ Meta+K Control+K');
});

test('Scenario: A nonsense query finds nothing: "zzqxv" shows Nothing found', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app');
  const palette = await search(page, 'zzqxv');
  await expect(palette.getByText('Nothing found for “zzqxv”.')).toBeVisible();
  await expect(palette.getByRole('region', { name: 'Evidence' })).toHaveCount(0);
});

test('Scenario: A name search lists that person first and no unrelated evidence', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app');
  // Sara, not the ticket's Fatima: only Sara's Senior AI Engineer application is in the Demo workspace this spec reads.
  const palette = await search(page, 'Sara');
  await expect(palette.getByRole('link', { name: 'Sara Al Qahtani · Senior AI Engineer' })).toBeVisible();
  await expect(palette.getByRole('link').first()).toHaveAccessibleName(/^Sara Al Qahtani/);
  for (const other of ['Arjun Menon', 'Priya Nair', 'Daniel Novak', 'Youssef Aziz'])
    await expect(palette.getByRole('region', { name: 'Evidence' }).getByText(other)).toHaveCount(0);
});
