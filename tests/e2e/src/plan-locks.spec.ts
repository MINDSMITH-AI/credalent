import { t } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { jobFor, onSmallPlan } from './plans.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P5-043, AIV-P5-070: what a workspace's plan does not include is locked, never an error. Its own workspace on a
// plan of 1 member and 1 live job with every switch off; no default plan is marked, so no other workspace changes.
// The guards' rules and every refusal, the audit export's too, are proven below this level
// (tests/integration/src/feature-guards.test.ts); the locked button's keyboard behaviour is packages/ui Locked.test.tsx.

test('a locked page and locked buttons with their reasons, never an error, and the way to the plan', async ({
  page,
}) => {
  const stamp = Date.now();
  const email = `omar+locks-${stamp}@example.com`;
  const made = await approvedWorkspace(email, `Gulf Talent Partners ${stamp}`);
  const jobId = await jobFor(made, 'Senior Backend Engineer');
  await onSmallPlan(made.workspaceId);
  await signIn(page, { email });
  await expect(page).toHaveURL(/\/app$/);

  // A locked page: 200, the shared locked state, no error page.
  const response = await page.goto(`/app/jobs/${jobId}/pack`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: t('featureLock.title') })).toBeVisible();
  await expect(page.getByText(/AED/)).toHaveCount(0);
  await expectAccessible(page);

  // AIV-P5-080: its note leads the workspace's owner to the plan. The page's states are Plan.test.tsx.
  await page.getByRole('link', { name: t('planUsage.see') }).click();
  await expect(page).toHaveURL(/\/app\/settings\/plan$/);
  await expect(page.getByRole('heading', { level: 1, name: t('planUsage.title') })).toBeVisible();
  const usage = page.getByRole('table', { name: t('planUsage.usage.title') });
  await expect(usage.getByRole('row', { name: /^Members/ })).toContainText('1 of 1');
  await expect(usage.getByRole('row', { name: /^Live jobs/ })).toContainText(t('planUsage.usage.states.up'));
  await expect(page.getByText(/AED/)).toHaveCount(0);
  await expectAccessible(page);

  // Each locked button is announced as disabled, with its reason.
  await page.goto('/app/jobs');
  const add = page.getByRole('button', { name: t('jobsList.add') });
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  await expect(add).toHaveAccessibleDescription(/1 of 1 live jobs/);
  await page.goto('/app/jobs/new');
  await expect(page.getByRole('heading', { name: t('featureLock.limitTitle') })).toBeVisible();
  await expect(page.getByRole('button', { name: t('jobNew.submit') })).toHaveCount(0);

  await page.goto('/app/settings/members');
  // AIV-P2-207: "Add people" stays open at the limit, as hiring owners and interviewers are free; the places are
  // shown on the team list (AIV-P2-208), and the form and the server refuse a paying role (feature-guards.test.ts).
  await expect(page.getByText(t('members.places.used', { used: 1, limit: 1 }))).toBeVisible();
  await expect(page.getByRole('link', { name: t('members.team.addPeople'), exact: true })).toBeVisible();

  await page.goto('/app/interviews');
  const calendar = page.getByRole('button', { name: t('interviews.calendar.title') });
  await expect(calendar).toHaveAttribute('aria-disabled', 'true');
});
