import { expect, test } from '@playwright/test';

// AIV-P3-004, AIV-P3-005: the public jobs pages' HTTP answers, over the jobs seed.ts publishes. What the list and a job
// page show is JobsList.test.tsx, JobDetail.test.tsx, jobs-list.test.ts and tests/integration/src/public-jobs.test.ts.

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

test('Scenario: Closed job: a job that is no longer open answers 404 with a link to all jobs', async ({ page }) => {
  const response = await page.goto('/jobs/no-longer-open-000000000000');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'This job is no longer open' })).toBeVisible();
  await page.getByRole('link', { name: 'See all jobs' }).click();
  await expect(page).toHaveURL('/jobs');
});
