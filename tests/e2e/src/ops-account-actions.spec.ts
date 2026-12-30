import { expect, test } from '@playwright/test';
import { gulfDay } from '@credalent/i18n/gulf-day';
import { signIn, signInOperator } from './auth.ts';
import { choose } from './choose.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, onTrial, PIA, teamOnSale } from './workspaces.ts';

// AIV-P5-057: the operator changes a workspace's seats and extends its trial from its page; a trial that ended is shown
// there and pauses nothing for the workspace's members. Amounts, both audit logs, the seat floor, the clock and the unchanged
// ranking are proven in tests/integration/src/subscriptions.test.ts and ops-status.test.ts; the dialogs' states in
// AccountActions.test.tsx. Synthetic names only.

const day = (offset: number) => gulfDay(new Date(Date.now() + offset * 86_400_000));

test('J0: the operator changes a plan’s seats after a preview with a reason', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const workspace = `Gulf Talent Partners ${stamp}`;
  const plan = `Team ${stamp}`;
  const { workspaceId } = await approvedWorkspace(`creator-${stamp}@example.com`, workspace);
  await signInOperator(page, PIA);
  await teamOnSale(page, plan);
  // AIV-P2-245: from the company's page, its tab, and the form opens with the company chosen.
  await page.goto(`/ops/workspaces/${workspaceId}`);
  const tab = (name: string) => page.getByRole('navigation', { name: 'Company pages' }).getByRole('link', { name });
  await tab('Subscription').click();
  await page.getByRole('link', { name: 'Start a subscription' }).click();
  await expect(page.getByRole('main')).toContainText(workspace);
  await choose(page.getByLabel('Plan', { exact: true }), { label: `${plan}, up to 10 members` });
  await page.getByLabel('Reason (required, kept in the audit log)').fill('Pilot agreement');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByRole('button', { name: 'Create subscription' }).click();
  await expect(page.getByRole('status')).toContainText('Subscription created.');

  await page.goto(`/ops/workspaces/${workspaceId}/subscription`);
  await page.getByRole('button', { name: 'Change plan or seats' }).click();
  const dialog = page.getByRole('dialog', { name: 'Change plan or seats' });
  await dialog.getByLabel('Seats').fill('12');
  await dialog.getByRole('button', { name: 'Preview' }).click();
  await expect(dialog).toContainText('Next invoice AED 1,690 before VAT instead of AED 1,450');
  await expectAccessible(page);
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Agreed on a call with the workspace admin');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`${plan}, 12 seats.`, { exact: false })).toBeVisible();
  await tab('Overview').click();
  await expect(page.getByText(/Plan or seats changed on .*: Agreed on a call with the workspace admin/)).toBeVisible();
});

test('J0: the console shows a trial that ended, the member is not paused, and the operator extends it', async ({
  browser,
  page,
  baseURL,
}) => {
  const stamp = `${Date.now()}`;
  const workspace = `Trial Agency (example) ${stamp}`;
  const email = `omar.agency+trial-${stamp}@example.com`;
  const { workspaceId } = await approvedWorkspace(email, workspace);
  await onTrial(workspaceId, day(-1));
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const member = await context.newPage();
  await signIn(member, { email });
  expect((await member.goto('/app/jobs/new'))?.status()).toBe(200);
  await context.close();

  await signInOperator(page, PIA);
  await page.goto(`/ops/workspaces/${workspaceId}`);
  const status = page.getByRole('term').filter({ hasText: 'Status' }).locator('+ dd');
  await expect(status).toHaveText('Trial ended');
  const tab = (name: string) => page.getByRole('navigation', { name: 'Company pages' }).getByRole('link', { name });
  await tab('Subscription').click();
  await page.getByRole('button', { name: 'Extend trial' }).click();
  const dialog = page.getByRole('dialog', { name: 'Extend trial' });
  await expect(dialog).toContainText(`Extend the trial of ${workspace} from`);
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Agreed on a call with the workspace admin');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Trial extended.' })).toBeVisible();
  // A running trial says how long is left (AIV-P5-056).
  await tab('Overview').click();
  await expect(status).toHaveText('Trial, 7 days left');
});
