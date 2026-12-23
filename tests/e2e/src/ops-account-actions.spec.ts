import { expect, test } from '@playwright/test';
import { signIn, signInOperator } from './auth.ts';
import { choose } from './choose.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, onTrial, PIA, teamOnSale } from './workspaces.ts';

// AIV-P5-057: the operator changes a workspace's seats and extends its trial from its page; a member of a workspace whose
// trial ended reads everything and cannot add a job. Amounts, both audit logs, the seat floor, the clock and the unchanged
// ranking are proven in tests/integration/src/subscriptions.test.ts and ops-status.test.ts; the dialogs' states in
// AccountActions.test.tsx. Synthetic names only.

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test('J0: the operator changes a plan’s seats after a preview with a reason', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const workspace = `Gulf Talent Partners ${stamp}`;
  const plan = `Team ${stamp}`;
  const { workspaceId } = await approvedWorkspace(`creator-${stamp}@example.com`, workspace);
  await signInOperator(page, PIA);
  await teamOnSale(page, plan);
  await page.goto('/ops/billing/new');
  await page.getByLabel('Workspace', { exact: true }).fill(workspace);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('list', { name: 'Workspaces that match' }).getByRole('button', { name: workspace }).click();
  await choose(page.getByLabel('Plan', { exact: true }), { label: `${plan}, up to 10 members` });
  await page.getByLabel('Reason (required, kept in the audit log)').fill('Pilot agreement');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByRole('button', { name: 'Create subscription' }).click();
  await expect(page.getByRole('status')).toContainText('Subscription created.');

  await page.goto(`/ops/workspaces/${workspaceId}`);
  await page.getByRole('button', { name: 'Change plan or seats' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Change plan or seats' });
  await dialog.getByLabel('Seats').fill('12');
  await dialog.getByRole('button', { name: 'Preview' }).click();
  await expect(dialog).toContainText('Next invoice AED 1,690 before VAT instead of AED 1,450');
  await expectAccessible(page);
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Agreed on a call with the workspace admin');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`${plan}, 12 seats.`, { exact: false })).toBeVisible();
  await expect(page.getByText(/Plan or seats changed on .*: Agreed on a call with the workspace admin/)).toBeVisible();
});

test('J0: a trial that ended pauses new work, and the operator extends it', async ({ browser, page, baseURL }) => {
  const stamp = `${Date.now()}`;
  const workspace = `Trial Agency (example) ${stamp}`;
  const email = `omar.agency+trial-${stamp}@example.com`;
  const { workspaceId } = await approvedWorkspace(email, workspace);
  await onTrial(workspaceId, day(-1));
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const member = await context.newPage();
  await signIn(member, { email });
  await member.goto('/app/jobs');
  await expect(member.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
  await expect(member.getByText('Trial ended', { exact: true })).toBeVisible();
  await expectAccessible(member);
  expect((await member.goto('/app/jobs/new'))?.status()).toBe(403);
  await expect(member.getByRole('heading', { level: 1, name: 'Trial ended' })).toBeVisible();
  // Non-operators are refused on the workspace's console page.
  expect((await member.goto(`/ops/workspaces/${workspaceId}`))?.status()).toBe(403);

  await signInOperator(page, PIA);
  await page.goto(`/ops/workspaces/${workspaceId}`);
  await page.getByRole('button', { name: 'Extend trial' }).click();
  const dialog = page.getByRole('dialog', { name: 'Extend trial' });
  await expect(dialog).toContainText(`Extend the trial of ${workspace} from`);
  await expectAccessible(page);
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Agreed on a call with the workspace admin');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Trial extended.' })).toBeVisible();

  expect((await member.goto('/app/jobs/new'))?.status()).toBe(200);
  await context.close();
});
