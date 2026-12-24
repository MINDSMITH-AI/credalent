import { expect, test, type Page } from '@playwright/test';
import { completeCandidateSignUp, newAddress } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { earlierGuestApplication } from './workspaces.ts';

// AIV-P3-012 and AIV-P3-009, journey J5: an earlier guest application reaches the account that later signs up with its
// email. Applying, the stages and withdrawing are j5-candidate-journey.spec.ts; the page's states are
// MyApplications.test.tsx; who sees what is tests/integration/src/apply.test.ts. Synthetic people only.

async function signUp(page: Page, fullName: string, email: string) {
  await page.goto('/candidates/signup');
  await completeCandidateSignUp(page, fullName, email);
  await expect(page).toHaveURL(/\/candidates\/me$/);
}

// AIV-P3-009, journey J5 step 7. The confirmation email is proven in apply.test.ts (integration): no worker runs here.
test('Scenario: Earlier guest applications are still found after sign-up with the same email', async ({ page }) => {
  const priya = { name: 'Priya Nair', email: newAddress('priya.nair') };
  await earlierGuestApplication('QA Automation Engineer', priya.name, priya.email);

  await signUp(page, priya.name, priya.email);
  await expect(page.getByText('Priya, you have 1 application in progress.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem')).toContainText(['QA Automation Engineer']);
  await expectAccessible(page);
});
