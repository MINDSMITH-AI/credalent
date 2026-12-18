import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './gallery.ts';

// AIV-P3-005, journey J5 step 4: each of the five synthetic jobs published by seed.ts, opened from the jobs list.
// AIV-P1-373: each lists only competencies of its family. AIV-P1-374: the evidence lines speak to the candidate, About
// the role, the Apply card, the company kept hidden by the descriptor, and the keyboard path.
const open = async (page: Page, title: string) => {
  // Searched by title: auto-listed jobs of other specs push the seeded ones off the first page of the list.
  await page.goto(`/jobs?q=${encodeURIComponent(title)}`);
  await page.getByRole('link', { name: title, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
};

for (const [title, employer, pay, competencies] of [
  [
    'Senior AI Engineer',
    'A BNPL fintech · DIFC, Dubai',
    'AED 35,000 to 48,000 a month',
    ['Retrieval', 'Python', 'Product judgement', 'Testing and quality'],
  ],
  [
    'Real Estate Sales Consultant',
    'A property brokerage · Dubai',
    'Pay band not disclosed',
    ['Client needs', 'Negotiation', 'Market knowledge', 'Follow-up discipline'],
  ],
] as const) {
  test(`${title}: only its own family's competencies, each said to me, with its level`, async ({ page }) => {
    await open(page, title);
    await expect(page).toHaveURL(/\/jobs\/[a-z0-9-]+-[0-9a-f]{12}$/);
    // Scenario: Company stays hidden only when the employer chose it: the descriptor, never the name.
    await expect(page.getByText(`${employer} · Company not shown`, { exact: true })).toBeVisible();
    await expect(page.getByText('You need a free account to apply.')).toBeVisible();
    await expect(page.getByText(pay, { exact: true })).toBeVisible();
    const needs = page.getByRole('region', { name: 'What this job needs' });
    await expect(needs.getByRole('heading', { level: 3 })).toHaveText([...competencies]);
    // Scenario Outline (AIV-P1-373): "Testing and quality" only on an engineering job.
    if (title === 'Real Estate Sales Consultant') await expect(needs).not.toContainText('Testing and quality');
    // AIV-P1-374: the recruiter's third person never reaches the candidate.
    await expect(needs).not.toContainText(/\bthey\b|\btheir\b/i);
    await expect(needs.getByRole('listitem').first()).toContainText('Advanced (4 of 5)');
    // Private fields are never shown: no weight, client name, other candidate or score.
    await expect(page.getByRole('main')).not.toContainText(/weight|%|score/i);
    // seed.ts's client for the banking job: not on any page, nor in the data sent with it, nor in the address.
    expect((await page.content()).includes('Dune Logistics')).toBe(false);
    expect(page.url()).not.toMatch(/dune/i);
    await expectAccessible(page);
  });
}

test('Apply, signed out, asks for the free account', async ({ page }) => {
  await open(page, 'Senior AI Engineer');
  // Signed out, Apply asks for the free account (AIV-P3-016).
  await page.getByRole('link', { name: 'Apply for this job' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in to your candidate account' })).toBeVisible();
});

// AIV-P3-011: the job page's link opens the check with that job chosen (#158's handover).
test("the check's link from a job page preselects that job", async ({ page }) => {
  await open(page, 'Senior AI Engineer');
  const slug = new URL(page.url()).pathname.split('/').pop();
  await page.getByRole('link', { name: 'Check my CV against this job, free' }).click();
  await expect(page).toHaveURL(`/candidates/cv-check?job=${slug}`);
  await expect(
    page.getByRole('combobox', { name: 'Check against' }).getByRole('option', { selected: true }),
  ).toHaveText('Senior AI Engineer');
});

test('Scenario: Closed job: a job that is no longer open answers 404 with a link to all jobs', async ({ page }) => {
  const response = await page.goto('/jobs/no-longer-open-000000000000');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'This job is no longer open' })).toBeVisible();
  await page.getByRole('link', { name: 'See all jobs' }).click();
  await expect(page).toHaveURL('/jobs');
});
