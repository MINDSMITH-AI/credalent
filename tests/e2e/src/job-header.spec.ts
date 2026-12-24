import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-712 on AP's workspace "Demo" (seed.ts): Senior AI Engineer is approved, Senior Product Designer a draft. The
// stepper's states and links, and the hiring owner control, are JobHeader.test.tsx; the refusals job-pages.test.ts.

// AIV-P1-712: the switcher keeps the step, and falls back with a reason where the destination is locked.
test('Scenario: Switching jobs keeps the step and explains a fall back', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Senior AI Engineer' })).toBeVisible();
  const id = /\/app\/jobs\/([0-9a-f-]+)\//.exec(page.url())?.[1] ?? '';
  await page.goto(`/app/jobs/${id}/interviews`);
  await page.getByRole('button', { name: 'Switch job' }).click();
  await page.getByRole('combobox', { name: 'Search jobs' }).fill('Product Designer');
  await page.keyboard.press('Enter');
  // Its scoring guide is a draft: Interviews is open before approval, so the step is kept.
  await expect(page).toHaveURL(/\/app\/jobs\/[0-9a-f-]+\/interviews$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Senior Product Designer' })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Stages of this job' }).locator('[aria-current="page"]'),
  ).toContainText('Interviews');
  // From Evidence, which a draft locks, it lands on the scoring guide and says why.
  await page.goto(`/app/jobs/${id}/evidence`);
  await page.getByRole('button', { name: 'Switch job' }).click();
  await page.getByRole('option', { name: /Senior Product Designer/ }).click();
  await expect(page).toHaveURL(/\/rubric\?locked=evidence$/);
  await expect(page.getByText('Evidence starts once the scoring guide is approved.')).toBeVisible();
  await expectAccessible(page);
});
