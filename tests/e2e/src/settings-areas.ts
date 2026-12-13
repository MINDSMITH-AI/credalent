import { expect, type Page } from '@playwright/test';

// AIV-P1-516: Settings' six areas start closed. Opens every one, retried until React has hydrated: a click before it
// does nothing.
export async function openAreas(page: Page) {
  const toggles = page.getByRole('button', { name: /^Show details, / });
  // The page's loading skeleton already shows the h1, so wait for the six areas before opening them.
  await expect(toggles).toHaveCount(6);
  for (const toggle of await toggles.all())
    await expect(async () => {
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click({ timeout: 1000 });
      await expect(toggle).toHaveAttribute('aria-expanded', 'true', { timeout: 500 });
    }).toPass();
}
