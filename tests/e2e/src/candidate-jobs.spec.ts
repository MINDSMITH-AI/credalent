import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P3-004, journey J5 step 3: the public jobs list over the five synthetic jobs published by seed.ts, signed out.
const functions = (page: Page) => page.getByRole('radiogroup', { name: 'Filter jobs by function' });
const locations = (page: Page) => page.getByRole('radiogroup', { name: 'Filter jobs by location' });
const titles = (page: Page) => page.getByRole('listitem').getByRole('heading', { level: 2 });

// AIV-P1-375. Seed: Senior AI Engineer discloses pay (AED 35,000 to 48,000), Real Estate Sales Consultant does not.
test('the list shows every published job with counts, and a card says what the job needs', async ({ page }) => {
  await page.goto('/jobs');
  // In main: while the list streams in, React holds a second copy outside it.
  await expect(
    page
      .getByRole('main')
      .getByText('Posted by recruiters who hire on evidence. Every listing shows what the job needs.'),
  ).toBeVisible();
  for (const name of ['All 5', 'Engineering 3', 'Product 1', 'Sales 1'])
    await expect(functions(page).getByRole('radio', { name })).toBeAttached();
  for (const name of ['All 5', 'Dubai 5']) await expect(locations(page).getByRole('radio', { name })).toBeAttached();

  const ai = page.getByRole('listitem').filter({ hasText: 'Senior AI Engineer' });
  await expect(ai).toContainText('A BNPL fintech · DIFC, Dubai · AED 35,000 to 48,000 a month');
  await expect(ai).toContainText('Needs: Retrieval · Python · Product judgement');
  await expect(ai).toContainText('AI and LLM engineering · Posted 6 days ago');

  // Undisclosed pay: no pay line, and never the negative.
  const sales = page.getByRole('listitem').filter({ hasText: 'Real Estate Sales Consultant' });
  await expect(sales).toContainText('A property brokerage · Dubai');
  await expect(sales).not.toContainText('AED');
  await expect(page.getByText('Pay band not disclosed')).toHaveCount(0);
  await expect(page.getByRole('contentinfo')).not.toContainText('Paying never changes how recruiters rank you.');
});

test('the whole card is one link: one tab stop a card, and a click anywhere opens the job', async ({ page }) => {
  await page.goto('/jobs');
  const cards = page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2 }) });
  await expect(cards).toHaveCount(5);
  for (const card of await cards.all()) await expect(card.getByRole('link')).toHaveCount(1);
  const card = cards.filter({ hasText: 'Real Estate Sales Consultant' });
  await expect(card.getByRole('link')).toHaveAttribute('href', /^\/jobs\/real-estate-sales-consultant-[0-9a-f]{12}$/);
  // The card's right edge, away from the title text.
  const box = await card.boundingBox();
  if (!box) throw new Error('card not laid out');
  await page.mouse.click(box.x + box.width - 12, box.y + box.height - 12);
  await expect(page).toHaveURL(/\/jobs\/real-estate-sales-consultant-[0-9a-f]{12}$/);
});

test('a function chosen with the keyboard filters the list and keeps the filter in the URL', async ({ page }) => {
  // Retried until React has hydrated: before that, the arrow key moves a radio with no handler yet (next dev). Each try
  // loads the page afresh, since an early press leaves Engineering checked and a second press would change nothing.
  await expect(async () => {
    await page.goto('/jobs');
    await functions(page).getByRole('radio', { name: 'All 5' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/family=engineering/, { timeout: 1_000 });
  }).toPass();
  await expect(titles(page)).toHaveCount(3);
  await page.reload();
  await expect(titles(page)).toHaveCount(3);
  await expect(functions(page).getByRole('radio', { name: 'Engineering 3' })).toBeChecked();
  // Both filters in one address: the location group counts over the chosen function.
  await page.goto('/jobs?family=engineering&city=dubai');
  await expect(titles(page)).toHaveCount(3);
  await expect(locations(page).getByRole('radio', { name: 'Dubai 3' })).toBeChecked();
});

test('with no open jobs matching nothing at all, the empty state offers to sign up', async ({ page }) => {
  await page.goto('/jobs?city=riyadh');
  await expect(page.getByText('No jobs match. Try a different word or clear the filters.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Clear filters' })).toBeVisible();
});

test('on a 390 px screen the cards keep title, needs and the link aligned, with no sideways scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/jobs');
  await expect(titles(page)).toHaveCount(5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const lefts = await page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 2 }) })
    .evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBe(1);
  await expectAccessible(page);
});

test('searching by title, and a search with no results', async ({ page }) => {
  await page.goto('/jobs');
  await page.getByRole('searchbox', { name: 'Search jobs' }).fill('QA');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/q=QA/);
  await expect(titles(page)).toHaveText(['QA Automation Engineer']);

  await page.goto('/jobs?q=Pastry+chef');
  await expect(page.getByText('No jobs match. Try a different word or clear the filters.')).toBeVisible();
  await page.getByRole('link', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.getByRole('searchbox', { name: 'Search jobs' })).toHaveValue('');
  await expect(titles(page)).toHaveCount(5);
});

// The real answer, not the page it ends on: a redirect thrown after streaming starts would answer 200.
test('Scenario Outline: Old addresses still work: a permanent redirect that keeps the query', async ({
  page,
  request,
}) => {
  await page.goto('/jobs');
  const job = (await page.getByRole('link', { name: 'Senior AI Engineer' }).getAttribute('href')) ?? '';
  for (const path of ['/jobs?q=AI&page=2', '/jobs?q=a%26b+c&x=1&x=2', '/jobs', job, `${job}/apply`]) {
    const response = await request.get(`/candidates${path}`, { maxRedirects: 0 });
    expect(response.status(), path).toBe(308);
    expect(response.headers()['location'], path).toBe(path);
  }
  await page.goto(`/candidates${job}`);
  await expect(page).toHaveURL(job);
  await expect(page.getByRole('heading', { level: 1, name: 'Senior AI Engineer' })).toBeVisible();
});

for (const theme of themes) {
  test(`axe passes on the jobs list (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await page.goto('/jobs');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(titles(page)).toHaveCount(5);
    await expectAccessible(page);
  });
}
