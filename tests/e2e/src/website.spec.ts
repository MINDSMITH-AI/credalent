import { expect, test } from '@playwright/test';
import { expectAccessible, hydrated } from './gallery.ts';

// J7 step 3: "Tell us the role you need" (AIV-P5-014). The hero card, the header and the calls to action are component
// tests (features/marketing-home); that the team inbox gets one email, the limit of five an hour and the honeypot are
// tests/integration/src/role-family-request.test.ts.

/** A fresh synthetic address per run: the local database keeps every request, and five an hour is the limit. */
const visitor = () => `nadia.rahman+${Date.now()}@example.com`;

test('Scenario: Requesting a role family', async ({ page }) => {
  await page.goto('/');
  // Scroll through every reveal, so axe checks each section's colours at full opacity, not skipped at 0.
  for (const reveal of await page.locator('.mk-reveal').all()) {
    await reveal.scrollIntoViewIfNeeded();
    await expect(reveal).toHaveCSS('opacity', '1');
  }
  await expectAccessible(page);
  const button = page.getByRole('button', { name: 'Tell us the role you need' });
  await hydrated(button);
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Tell us the role you need' });
  await dialog.getByLabel('Your name').fill('Nadia Rahman');
  await dialog.getByLabel('Work email').fill(visitor());
  await dialog.getByLabel('Job').fill('Actuarial analyst');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByText('Thanks. We will reply within two working days.')).toBeVisible();
});
