import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-049: the top-bar search. AP's workspace "Demo" has the seeded jobs and the Senior AI Engineer applicants
// (seed.ts). Evidence by meaning: AIV-P1-162. The palette's keys and states are RecruiterShell.test.tsx and
// useSearchController.test.tsx; who finds what is modules/evidence search.test.ts and
// tests/integration/src/evidence-search.test.ts.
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

test('Scenario: Find a candidate: "Sara" opens her profile, and the query never travels in the URL', async ({
  page,
}) => {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await signIn(page, { email: AP });
  await page.goto('/app');
  const palette = await search(page, 'Sara');
  const sara = palette.getByRole('link', { name: 'Sara Al Qahtani · Senior AI Engineer' });
  await expect(sara).toHaveCount(1);
  await expect(sara).toHaveAttribute('href', /^\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/);
  await expectAccessible(page);
  // AGENTS.md 1.2: a name searched for is in no address and no browser storage.
  expect(urls.filter((url) => url.includes('Sara'))).toEqual([]);
  expect(page.url()).not.toContain('Sara');
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('Sara');
  await sara.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani' })).toBeVisible();
});

// AIV-P1-162: evidence by meaning. The seed indexes the Demo workspace's evidence as the worker would, with the fake
// model the app searches with: one dimension per word and per word's first four letters (packages/ai providers.ts).
test('Scenario: Find evidence by meaning: "evaluation harness" finds llm-eval-harness and opens its card', async ({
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
  await result.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani' })).toBeVisible();
  await expect(page.locator(':focus')).toHaveAttribute('id', href?.split('#')[1] ?? '');
});
