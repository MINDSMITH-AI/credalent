import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P3-004, journey J5 step 3: the public jobs list over the five synthetic jobs published by seed.ts, signed out.
const chips = (page: Page) => page.getByRole('radiogroup', { name: 'Filter jobs' });
const titles = (page: Page) => page.getByRole('listitem').getByRole('heading', { level: 2 });

test('the list shows every published job with counts, and a card says who, what and when', async ({ page }) => {
  await page.goto('/jobs');
  // In main: while the list streams in, React holds a second copy outside it.
  await expect(
    page
      .getByRole('main')
      .getByText('Posted by recruiters who hire on evidence. Every listing shows what the job needs.'),
  ).toBeVisible();
  for (const name of ['All 5', 'Engineering 3', 'Product 1', 'Sales 1', 'Dubai 5'])
    await expect(chips(page).getByRole('radio', { name })).toBeAttached();
  const card = page.getByRole('listitem').filter({ hasText: 'Real Estate Sales Consultant' });
  await expect(card).toContainText('A property brokerage · Dubai');
  await expect(card.getByText('Sales', { exact: true })).toBeVisible();
  await expect(card).toContainText('Posted 2 days ago');
  await expect(card.getByRole('link', { name: 'View job: Real Estate Sales Consultant' })).toHaveAttribute(
    'href',
    /^\/jobs\/real-estate-sales-consultant-[0-9a-f]{12}$/,
  );
  await expect(page.getByText(/You meet/)).toHaveCount(0);
  await expect(page.getByRole('contentinfo')).toContainText('Paying never changes how recruiters rank you.');
});

test('a chip chosen with the keyboard filters the list and keeps the filter in the URL', async ({ page }) => {
  // Retried until React has hydrated: before that, the arrow key moves a radio with no handler yet (next dev). Each try
  // loads the page afresh, since an early press leaves Engineering checked and a second press would change nothing.
  await expect(async () => {
    await page.goto('/jobs');
    await chips(page).getByRole('radio', { name: 'All 5' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/filter=engineering/, { timeout: 1_000 });
  }).toPass();
  await expect(titles(page)).toHaveCount(3);
  await page.reload();
  await expect(titles(page)).toHaveCount(3);
  await expect(chips(page).getByRole('radio', { name: 'Engineering 3' })).toBeChecked();
});

test('searching by title, and a search with no results', async ({ page }) => {
  await page.goto('/jobs');
  await page.getByRole('searchbox', { name: 'Job title or skill' }).fill('QA');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/q=QA/);
  await expect(titles(page)).toHaveText(['QA Automation Engineer']);

  await page.goto('/jobs?q=Pastry+chef');
  await expect(page.getByText('No jobs match. Try a different word or clear the filters.')).toBeVisible();
  await page.getByRole('link', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.getByRole('searchbox', { name: 'Job title or skill' })).toHaveValue('');
  await expect(titles(page)).toHaveCount(5);
});

// The real answer, not the page it ends on: a redirect thrown after streaming starts would answer 200.
test('Scenario Outline: Old addresses still work: a permanent redirect that keeps the query', async ({
  page,
  request,
}) => {
  await page.goto('/jobs');
  const job = (await page.getByRole('link', { name: 'View job: Senior AI Engineer' }).getAttribute('href')) ?? '';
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
