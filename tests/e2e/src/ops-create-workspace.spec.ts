import { expect, test } from '@playwright/test';
import { signInOperator } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { createdByOperator, PIA } from './workspaces.ts';

// AIV-P5-056: the operator creates a customer's workspace on trial after a preview. Who is a member, the audit entries,
// idempotency and the trial's limit are proven in tests/integration/src/ops-create-workspace.test.ts; the dialog's
// states in NewWorkspaceClient.test.tsx; the 403 on the action in createWorkspace.test.ts. Synthetic names only.

test('J0: the operator previews a new trial workspace, creates it and sees it listed', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const name = `Trial Agency (example) ${stamp}`;
  await signInOperator(page, PIA);
  await page.goto('/ops/workspaces');
  // By keyboard: open the dialog, fill it in, Preview.
  await page.getByRole('button', { name: 'Create workspace' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Create workspace' });
  await dialog.getByLabel('Workspace name').fill(name);
  await dialog.getByRole('radio', { name: 'Agency' }).check();
  await dialog.getByLabel('Workspace admin’s email').fill(`omar.agency+new-${stamp}@example.com`);
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Preview' }).press('Enter');
  await expect(dialog).toContainText(`Create ${name}, a 14-day trial with 3 seats`);
  await dialog.getByRole('button', { name: 'Create workspace' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: `${name} is created.` })).toBeVisible();

  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row).toContainText('Trial, 14 days left');
  await expect(row).toContainText('0 of 3');
  const href = await row.getByRole('link', { name }).getAttribute('href');
  expect(await createdByOperator(href?.split('/').at(-1) ?? '')).toEqual({
    members: 0,
    invitations: 1,
    emails: 1,
    audited: 1,
  });
});
