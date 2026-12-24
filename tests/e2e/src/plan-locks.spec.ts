import { t } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { jobFor, onSmallPlan } from './plans.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P5-043, AIV-P5-070: what a workspace's plan does not include is locked, never an error. Its own workspace on a
// plan of 1 member and 1 live job with every switch off; no default plan is marked, so no other workspace changes.
// The guards' rules and every refusal are proven below this level (tests/integration/src/feature-guards.test.ts).

test('a locked page, locked buttons by keyboard with their reasons, and a refused export', async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const email = `omar+locks-${stamp}@example.com`;
  const made = await approvedWorkspace(email, `Gulf Talent Partners ${stamp}`);
  const jobId = await jobFor(made, 'Senior Backend Engineer');
  await onSmallPlan(made.workspaceId);
  await signIn(page, { email });
  await expect(page).toHaveURL(/\/app$/);

  // A locked page: 200, the shared locked state, no error page. Light, then dark.
  const response = await page.goto(`/app/jobs/${jobId}/pack`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: t('featureLock.title') })).toBeVisible();
  await expect(page.getByText(/AED/)).toHaveCount(0);
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'light' });

  // A locked button: focusable, announced as disabled with its reason, and Enter does nothing.
  await page.goto('/app/jobs');
  const add = page.getByRole('button', { name: t('jobsList.add') });
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  await expect(add).toHaveAccessibleDescription(/1 of 1 live jobs/);
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(add).toBeFocused();
  await expect(page).toHaveURL(/\/app\/jobs$/);

  await page.goto('/app/jobs/new');
  await expect(page.getByRole('heading', { name: t('featureLock.limitTitle') })).toBeVisible();
  await expect(page.getByRole('button', { name: t('jobNew.submit') })).toHaveCount(0);

  await page.goto('/app/settings#members');
  const invite = page.getByRole('button', { name: t('members.invite.title'), exact: true });
  await expect(invite).toHaveAttribute('aria-disabled', 'true');
  await expect(invite).toHaveAccessibleDescription(/1 of 1 members/);
  await expectAccessible(page);

  await page.goto('/app/interviews');
  const calendar = page.getByRole('button', { name: t('interviews.calendar.title') });
  await expect(calendar).toHaveAttribute('aria-disabled', 'true');

  const refused = await page.request.get(`/app/jobs/${jobId}/audit/export`);
  expect(refused.status()).toBe(403);
  expect(await refused.json()).toEqual({ error: 'feature_not_in_plan', feature: 'export.audit' });
});
