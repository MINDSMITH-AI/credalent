import { signIn } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { WAITING } from './workspaces.ts';
import { choose } from './choose.ts';
import { expect, test } from '@playwright/test';

// AIV-P1-001 J1 step 1: a recruiter signs in with no workspace yet, creates one and lands in it. While new workspaces
// need approval (AIV-P2-039, on by default) it shows the waiting page; ops-approvals.spec.ts continues the journey.
// Each run signs in as a new synthetic address (Nadia, the solo recruiter persona), so a reused database works too.
// "Something else" and a failed create are CreateWorkspaceForm.test.tsx; a second workspace from a stale tab is refused
// in createWorkspace.test.ts; what is stored is tests/integration/src/workspaces.test.ts.

test('Scenario: A new workspace is created and I land in it (waiting for approval)', async ({ page }) => {
  await signIn(page, { email: `nadia+${Date.now()}@example.com` });
  // AIV-P1-165 "Someone with no workspace is offered to create one first".
  await expect(page.getByRole('heading', { level: 1, name: 'Create workspace' })).toBeVisible();
  // AIV-P1-165 "Creating a workspace asks only what it needs": an example mail host pre-fills no company.
  await expect(page.getByLabel('Company')).toHaveValue('');
  await expectAccessible(page);

  await page.getByLabel('Company').fill('Demo Hiring Co');
  const focus = page.getByLabel('What do you hire for most?');
  // A pick made before React hydrates is reset by the controlled select (AIV-P1-501 flake).
  await hydrated(focus);
  await choose(focus, { label: 'AI and LLM engineering' });
  await page.getByRole('button', { name: 'Create workspace' }).click();

  // AIV-P1-165 "Waiting for approval says what happens next".
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Waiting for approval' })).toBeVisible();
  await expect(page.getByText(WAITING)).toBeVisible();
  // Operator approval is still required before any job can be added: every recruiter route shows the waiting page.
  await page.goto('/app/jobs/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Waiting for approval' })).toBeVisible();
  await expect(page.getByLabel('Job title')).toHaveCount(0);
});
