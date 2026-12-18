import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-165 Scenario Outline: Send actions are off the pilot path, run by the "unconfigured" project: an app with
// OUTBOUND unset, so off, as on dev and in the pilot (playwright.config.ts). This app has no fake model, so the saved
// page's buttons are JobSaved.test.tsx; that the server queues no email and publishes nothing with the buttons gone is
// apps/web/src/server/notifications.test.ts and rubricEmails.test.ts.

// Alex's "Applied AI Engineer" (seed.ts): rubric version 2 approved, with a hiring owner, not published.
test('The rubric page offers no send or publish, in reading and in edit mode', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com' });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Applied AI Engineer' }).click();
  await page.getByRole('link', { name: /^1\. Scoring guide/ }).click();
  await expect(page).toHaveTitle('Scoring guide · Applied AI Engineer · Credalent');
  // Pilot mode: the apply-link icon has no link to give and says why (AIV-P1-669).
  await page.getByRole('button', { name: 'Apply link and visibility' }).click();
  await expect(page.getByLabel('Link for candidates')).toHaveCount(0);
  await expect(page.getByText(/candidate site opens after the pilot/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Send to the hiring owner' })).toHaveCount(0);
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Edit scoring guide' }).click();
  await expect(page.getByRole('button', { name: 'Save draft' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send changes for approval' })).toHaveCount(0);
  // Leaves without saving: nothing changes.
  await page.getByRole('button', { name: 'Cancel' }).click();
});
