import { expect, test as setup } from '@playwright/test';
import { authFile } from '../playwright.deployed.config.ts';

// AIV-P2-034: signs in once through the real Entra tenant as the synthetic recruiter named by E2E_RECRUITER_EMAIL and
// E2E_RECRUITER_PASSWORD, with tracing off (the config), and saves the session for the journeys project.
// shortcut: the Microsoft sign-in page is driven by role and label and has not met the live tenant yet; fix the
// locators here on the first run if the page differs.
const email = process.env['E2E_RECRUITER_EMAIL'];
const password = process.env['E2E_RECRUITER_PASSWORD'];

setup('sign in through Entra', async ({ page }) => {
  expect(email && password, 'E2E_RECRUITER_EMAIL and E2E_RECRUITER_PASSWORD are not set').toBeTruthy();
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Continue with email', exact: true }).click();
  // The box is named by the branding's placeholder (infra/scripts/entra-branding/apply.sh, usernameHintText).
  await page.getByRole('textbox', { name: /email|you@company\.com/i }).fill(email ?? '');
  await page.getByRole('button', { name: /^(next|continue)$/i }).click();
  await page.getByLabel(/password/i).fill(password ?? '');
  await page.getByRole('button', { name: /^sign in$/i }).click();
  // "Stay signed in?" appears only for some tenant settings.
  await page
    .getByRole('button', { name: /^no$/i })
    .click({ timeout: 5_000 })
    .catch(() => undefined);
  await page.waitForURL(/\/app(\/|$)/, { timeout: 60_000 });
  await page.context().storageState({ path: authFile });
});
