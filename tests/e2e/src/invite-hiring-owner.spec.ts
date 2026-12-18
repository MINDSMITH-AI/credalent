import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';
import { describeJob, expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-280, J1: Add a job, then invite a hiring owner for it from the job header of the scoring guide the save moves to
// (AIV-P1-481); the header then reads the invitation. A fresh
// workspace with no hiring owner, its creator the admin. This project has outbound email on, so the invitation is
// emailed; the copy-link path with email off is InviteOwnerDialog.test.tsx, the server action memberActions.test.ts,
// and the one-job grant, the interviewer's refusal and the audit entry tests/integration/src/workspaces.test.ts.
// The fake model drafts from tests/e2e/ai-fixtures.json (the job-save.spec.ts description). Synthetic cast only.

const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';
const INVITED = /Hiring owner: invited Huda Client, not yet accepted/;

test('Scenario: Invite right after saving, from the keyboard', async ({ page }) => {
  const admin = `recruit.super.${Date.now()}@example.com`;
  await approvedWorkspace(admin, `RECRUIT-SUPER ${Date.now()}`);
  await signIn(page, { email: admin });
  await page.waitForURL(/\/app/);
  await page.goto('/app/jobs/new');
  const title = 'Senior QA Automation Engineer (E2E run 6 Dec)';
  await describeJob(page);
  await page.getByLabel('Job type').selectOption({ label: 'AI and LLM engineering' });
  await page.getByLabel('Job title').fill(title);
  await page.getByLabel('Job description').fill(DESCRIPTION);
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await expect(page.getByText('Weights total 100%')).toBeVisible();
  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Job saved\./ })).toBeFocused();

  // The job header of its scoring guide offers the invitation.
  const open = page.getByRole('button', { name: 'Invite someone new' });
  await open.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Invite a hiring owner' });
  await expect(dialog.getByRole('button', { name: 'Invite' })).toBeDisabled();
  await dialog.getByLabel('Name').fill('Huda Client');
  await dialog.getByLabel('Email').fill('huda@example.com');
  await expect(
    dialog.getByText(`Huda Client gets access to ${title} only, as its hiring owner, once they accept.`),
  ).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Invite' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Invitation emailed to huda@example.com.')).toBeVisible();
  // The URL carries opaque ids only (AGENTS.md 1.2).
  expect(page.url()).not.toContain('huda');

  // The header reads the invitation, and the recruiter can still approve the scoring guide herself.
  await expect(page.getByRole('heading', { name: INVITED })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve scoring guide' })).toBeVisible();
});
