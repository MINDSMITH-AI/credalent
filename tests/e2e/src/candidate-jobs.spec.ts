import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './gallery.ts';

// AIV-P3-004, journey J5 step 3: the public jobs list over the five synthetic jobs published by seed.ts, signed out.
// Every approved guide of the other specs is listed too (AIV-P1-668), so no count here is absolute and a seeded job is
// found by searching for its title: the first page holds only 20 jobs.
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
  for (const name of [/^All \d+$/, /^Engineering \d+$/, /^Product \d+$/, /^Sales \d+$/])
    await expect(functions(page).getByRole('radio', { name })).toBeAttached();
  for (const name of [/^All \d+$/, /^Dubai \d+$/])
    await expect(locations(page).getByRole('radio', { name })).toBeAttached();

  await page.goto('/jobs?q=Senior+AI+Engineer');
  // seed.ts's listing, not another spec's approved job of the same title (AIV-P1-668).
  const ai = page.getByRole('listitem').filter({ hasText: 'Senior AI Engineer' }).filter({ hasText: 'A BNPL fintech' });
  await expect(ai).toContainText('A BNPL fintech · DIFC, Dubai · AED 35,000 to 48,000 a month');
  await expect(ai).toContainText('Needs: Retrieval · Python · Product judgement');
  await expect(ai).toContainText('AI and LLM engineering · Posted 6 days ago');

  // Undisclosed pay: no pay line, and never the negative.
  await page.goto('/jobs?q=Real+Estate+Sales+Consultant');
  const sales = page.getByRole('listitem').filter({ hasText: 'Real Estate Sales Consultant' });
  await expect(sales).toContainText('A property brokerage · Dubai');
  await expect(sales).not.toContainText('AED');
  await expect(page.getByText('Pay band not disclosed')).toHaveCount(0);
  await expectAccessible(page);
});

test('a function chosen with the keyboard filters the list and keeps the filter in the URL', async ({ page }) => {
  // Retried until React has hydrated: before that, the arrow key moves a radio with no handler yet (next dev). Each try
  // loads the page afresh, since an early press leaves Engineering checked and a second press would change nothing.
  await expect(async () => {
    await page.goto('/jobs');
    await functions(page)
      .getByRole('radio', { name: /^All \d+$/ })
      .focus();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/family=engineering/, { timeout: 1_000 });
  }).toPass();
  await page.reload();
  await expect(functions(page).getByRole('radio', { name: /^Engineering \d+$/ })).toBeChecked();
  // The filter keeps an engineering job and drops a sales one, whatever else is listed.
  await page.goto('/jobs?family=engineering&q=Senior+AI+Engineer');
  await expect(titles(page).filter({ hasText: 'Senior AI Engineer' }).first()).toBeVisible();
  await page.goto('/jobs?family=sales&q=Senior+AI+Engineer');
  await expect(titles(page)).toHaveCount(0);
  // Both filters in one address: the location group counts over the chosen function.
  await page.goto('/jobs?family=engineering&city=dubai&q=Senior+AI+Engineer');
  await expect(titles(page).filter({ hasText: 'Senior AI Engineer' }).first()).toBeVisible();
  await expect(locations(page).getByRole('radio', { name: /^Dubai \d+$/ })).toBeChecked();
});

test('searching by title, and a search with no results', async ({ page }) => {
  await page.goto('/jobs');
  await page.getByRole('searchbox', { name: 'Search jobs' }).fill('QA');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/q=QA/);
  await expect(
    page.getByRole('heading', { level: 2, name: 'QA Automation Engineer', exact: true }).first(),
  ).toBeVisible();
  await expect(titles(page).filter({ hasText: 'Senior AI Engineer' })).toHaveCount(0);

  await page.goto('/jobs?q=Pastry+chef');
  await expect(page.getByText('No jobs match. Try a different word or clear the filters.')).toBeVisible();
  await page.getByRole('link', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.getByRole('searchbox', { name: 'Search jobs' })).toHaveValue('');
  await expect(titles(page).first()).toBeVisible();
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
