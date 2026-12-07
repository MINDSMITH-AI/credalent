import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P3-012, journey J5 step 10: My applications at /candidates/me, against the mocked tenant (tests/e2e/mock-oidc.ts).
// Every stage, the isolation between candidates and the contract are proven against PostgreSQL in
// tests/integration/src/apply.test.ts and the wording in MyApplications.test.tsx. Synthetic people only; each test signs
// up a new address, so a reused database starts it with no applications.

// Its own client address: the apply form allows 10 sends a minute from one, and apply.spec.ts sends its own.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.12' } });

async function signUp(page: Page, fullName: string) {
  await page.goto('/candidates/signup');
  await page.getByRole('button', { name: 'Create free account', exact: true }).click();
  await page
    .getByLabel('Email', { exact: true })
    .fill(`my.applications.${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill(fullName);
  await page.getByLabel('What kind of work do you do?').selectOption({ label: 'AI and LLM engineering' });
  await page.getByRole('button', { name: 'Create free account' }).click();
  await expect(page).toHaveURL(/\/candidates\/me$/);
}

async function apply(page: Page, title: string) {
  await page.goto('/candidates/jobs');
  await page.getByRole('link', { name: `View job: ${title}` }).click();
  await page.getByRole('link', { name: 'Apply' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Apply for ${title}` })).toBeVisible();
  await page.getByRole('checkbox', { name: /^I agree that the hiring team/ }).check();
  await page.getByRole('button', { name: 'Send application' }).click();
  await expect(page.getByText(`Application sent for ${title}.`)).toBeVisible();
}

test('Scenario: No applications yet, then the two I applied to, each with its stage', async ({
  page,
  context,
  baseURL,
}) => {
  await signUp(page, 'Huda Al Mansoori');
  await expect(page.getByText('You have not applied to any job yet.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse jobs' })).toHaveAttribute('href', '/candidates/jobs');
  await expectAccessible(page);

  await apply(page, 'Senior AI Engineer');
  await apply(page, 'Senior Software Engineer, Banking');
  await page.getByRole('link', { name: 'Go to My applications' }).click();
  await expect(page.getByText('Huda, you have 2 applications in progress.')).toBeVisible();
  const row = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Senior AI Engineer' });
  await expect(row).toContainText('A BNPL fintech · DIFC, Dubai');
  await expect(row).toContainText('Received');
  await expect(page.getByRole('main')).not.toContainText(/score|rank|shortlist|Candidate site employers/i);

  for (const theme of themes) {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // The keyboard path: the row's link opens the job.
  await page.getByRole('link', { name: 'View job: Senior AI Engineer' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/candidates\/jobs\/senior-ai-engineer-/);
});

test("Scenario: One candidate never sees another's applications: an application id opens nothing", async ({ page }) => {
  await signUp(page, 'Arjun Mehta');
  const response = await page.goto('/candidates/me/0190d4a2-0000-7000-8000-00000000d001');
  expect(response?.status()).toBe(404);
});

test('Scenario: Signed out: I am asked to sign in and return here afterwards', async ({ page }) => {
  await page.goto('/candidates/me');
  await expect(page).toHaveURL(/\/candidates\/sign-in\?next=%2Fcandidates%2Fme$/);
});
