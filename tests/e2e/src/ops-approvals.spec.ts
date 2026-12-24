import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvalRow, decisionEmails, PIA, signUpWorkspace } from './workspaces.ts';

// AIV-P2-039 (ADR-012): new workspaces wait for an operator while the pilot runs. Each run signs up fresh synthetic
// addresses (the Nadia Freelance persona), so a reused local database works too. "New workspaces need approval" stays
// on here: turning it off would change every other spec's sign-up running in parallel, so the change itself is proven
// in tests/integration/src/ops-approvals.test.ts and the card in Approvals.test.tsx.
// Each decision queues the creator's email (OUTBOUND on here); nothing is delivered. Synthetic people only.

test('Scenario: The operator rejects with a reason, and the creator sees it', async ({ browser, page, baseURL }) => {
  const base = baseURL ?? '';
  const stamp = `${Date.now()}`;
  const name = `Turned Away ${stamp}`;
  const creatorEmail = `nadia+reject-${stamp}@example.com`;
  const creator = await signUpWorkspace(browser, base, creatorEmail, name);
  await signIn(page, { email: PIA });
  await page.goto('/ops/approvals');
  await expectAccessible(page);
  await approvalRow(page, name)
    .getByRole('button', { name: `Do not approve ${name}` })
    .click();
  const dialog = page.getByRole('dialog', { name: `Do not approve ${name}?` });
  const confirm = dialog.getByRole('button', { name: 'Confirm' });
  await dialog.getByRole('textbox', { name: 'Reason' }).fill("Outside the pilot's agreed teams");
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(approvalRow(page, name)).toHaveCount(0);
  expect(await decisionEmails(creatorEmail)).toEqual(['workspace-rejected']);

  await creator.page.goto('/app/jobs');
  await expect(creator.page.getByRole('heading', { level: 1, name: 'Your workspace was not approved' })).toBeVisible();
  await expect(
    creator.page.getByText("Your workspace was not approved. Reason: Outside the pilot's agreed teams"),
  ).toBeVisible();
  await creator.context.close();
});

test('Scenario: The operator approves a waiting workspace, and the creator gets in', async ({
  browser,
  page,
  baseURL,
}) => {
  const stamp = `${Date.now()}`;
  const name = `Welcomed ${stamp}`;
  const creatorEmail = `nadia+approve-${stamp}@example.com`;
  const creator = await signUpWorkspace(browser, baseURL ?? '', creatorEmail, name);
  await signIn(page, { email: PIA });
  await page.goto('/ops/approvals');
  const approve = approvalRow(page, name).getByRole('button', { name: `Approve ${name}`, exact: true });
  await hydrated(approve);
  await approve.click();
  await page
    .getByRole('dialog', { name: `Approve ${name}?` })
    .getByRole('button', { name: 'Confirm' })
    .click();
  await expect(approvalRow(page, name)).toHaveCount(0);
  // The row leaves the list before the decision is saved: reload until the workspace is open.
  await expect(async () => {
    await creator.page.goto('/app/jobs/new');
    await expect(creator.page.getByRole('heading', { level: 1, name: 'Add a job' })).toBeVisible({ timeout: 2000 });
  }).toPass();
  expect(await decisionEmails(creatorEmail)).toEqual(['workspace-approved']);
  await creator.context.close();
});
