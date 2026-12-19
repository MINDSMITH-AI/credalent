import { expect, test, type Page } from '@playwright/test';
import { completeCandidateSignUp, newAddress } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { earlierGuestApplication } from './workspaces.ts';

// AIV-P3-012, journey J5 step 10: My applications at /candidates/me (and step 12, AIV-P3-014: withdraw one), against the mocked tenant (tests/e2e/mock-oidc.ts).
// Every stage, the isolation between candidates and the contract are proven against PostgreSQL in
// tests/integration/src/apply.test.ts and the wording in MyApplications.test.tsx. Synthetic people only; each test signs
// up a new address, so a reused database starts it with no applications.

// Its own client address: the apply form allows 10 sends a minute from one, and apply.spec.ts sends its own.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.12' } });

async function signUp(page: Page, fullName: string, email = newAddress('my.applications')) {
  await page.goto('/candidates/signup');
  await completeCandidateSignUp(page, fullName, email);
  await expect(page).toHaveURL(/\/candidates\/me$/);
}

/**
 * Sends the apply form, with the name and email the account filled in. `from`: the employer line of the listing, where
 * another spec's workspace publishes a job of the same title (job-actions.spec.ts's "Senior AI Engineer").
 */
async function apply(page: Page, title: string, from?: string) {
  await page.goto(`/jobs?q=${encodeURIComponent(title)}`);
  const listings = page.getByRole('article');
  await (from ? listings.filter({ hasText: from }) : listings).getByRole('link', { name: title, exact: true }).click();
  await page.getByRole('link', { name: 'Apply' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Apply for ${title}` })).toBeVisible();
  await page.getByRole('checkbox', { name: /^I agree that the hiring team/ }).check();
  await page.getByRole('button', { name: 'Send application' }).click();
  await expect(page.getByText(`Application sent for ${title}.`)).toBeVisible();
}

test('Scenario: No applications yet, then the two I applied to, each with its stage', async ({ page }) => {
  await signUp(page, 'Huda Al Mansoori');
  await expect(
    page.getByText(
      'You will see each application here, with its status at every stage and any evidence a recruiter asks you for.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse jobs' })).toHaveAttribute('href', '/jobs');

  await apply(page, 'Senior AI Engineer', 'A BNPL fintech');
  await apply(page, 'Senior Software Engineer, Banking');
  await page.getByRole('link', { name: 'Go to My applications' }).click();
  await expect(page.getByText('Huda, you have 2 applications in progress.')).toBeVisible();
  const row = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Senior AI Engineer' });
  await expect(row).toContainText('A BNPL fintech · DIFC, Dubai');
  await expect(row).toContainText('Received');
  await expect(page.getByRole('main')).not.toContainText(/score|rank|shortlist|Candidate site employers/i);

  await expectAccessible(page);

  // AIV-P3-014, journey J5 step 12: withdraw one application, after a confirmation; the other is unchanged. The stage
  // move, its audit entry and the recruiter side are proven in tests/integration/src/candidate-erasure.test.ts.
  await page.getByRole('button', { name: 'Withdraw application: Senior Software Engineer, Banking' }).click();
  const dialog = page.getByRole('dialog', { name: 'Withdraw your application for Senior Software Engineer, Banking?' });
  await expect(dialog).toContainText('The hiring team will see that you withdrew. This cannot be undone.');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await expect(dialog).toBeHidden();
  const bank = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Senior Software Engineer, Banking' });
  await expect(bank).toContainText('Withdrawn');
  await expect(bank.getByRole('button', { name: /Withdraw application/ })).toHaveCount(0);
  await expect(row).toContainText('Received');
  await expect(page.getByText('Huda, you have 1 application in progress.')).toBeVisible();

  // "Delete my account and data" asks for the email first; axe on its dialog, then Cancel deletes nothing. Deleting is
  // proven in tests/integration/src/candidate-erasure.test.ts.
  await page.getByRole('button', { name: 'Delete my account and data' }).click();
  const deletion = page.getByRole('dialog', { name: 'Delete your account and data?' });
  await expect(deletion.getByLabel('Type your email to confirm')).toBeVisible();
  await expectAccessible(page);
  await deletion.getByRole('button', { name: 'Cancel' }).click();
  await expect(deletion).toBeHidden();
  // The dialog hands focus back to its button as it closes; moving focus before that loses it to the button.
  await expect(page.getByRole('button', { name: 'Delete my account and data' })).toBeFocused();

  // The keyboard path: the row's link opens the job.
  await page.getByRole('link', { name: 'View job: Senior AI Engineer' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/jobs\/senior-ai-engineer-/);
});

// AIV-P3-009, journey J5 step 7. The confirmation email is proven in apply.test.ts (integration): no worker runs here.
test('Scenario: Earlier guest applications are still found after sign-up with the same email, and by nobody else', async ({
  page,
  browser,
}) => {
  const priya = { name: 'Priya Nair', email: newAddress('priya.nair') };
  await earlierGuestApplication('QA Automation Engineer', priya.name, priya.email);
  const other = await (await browser.newContext()).newPage();
  await signUp(other, 'Arjun Mehta');
  await expect(
    other.getByText(
      'You will see each application here, with its status at every stage and any evidence a recruiter asks you for.',
    ),
  ).toBeVisible();
  await other.context().close();

  await signUp(page, priya.name, priya.email);
  await expect(page.getByText('Priya, you have 1 application in progress.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem')).toContainText(['QA Automation Engineer']);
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
