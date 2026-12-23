import { expect, test, type Page } from '@playwright/test';
import { signIn, signInOperator } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, PIA } from './workspaces.ts';
import { choose } from './choose.ts';

// AIV-P5-028: the operator console's Create a subscription at /ops/billing/new (artboard 2.5). Each run makes its own
// stamped synthetic workspace and plan, so a reused local database works ; money,
// idempotency, audit and the database's refusals are proven in tests/integration/src/subscriptions.test.ts. The pilot's
// 404 is in pilot-mode.pilot.spec.ts. Synthetic names and ids only.

/** A Team plan of the artboards, saved and put on sale through the console: AED 1,450 a month, 10 members. */
async function teamOnSale(page: Page, name: string) {
  await page.goto('/ops/billing/plans/new');
  await page.getByLabel('Plan name').fill(name);
  await page.getByLabel('One-line description').fill('For a hiring team.');
  await page.getByLabel('Price in AED').fill('1450');
  await page.getByLabel('Members included', { exact: true }).fill('10');
  await page.getByLabel('Live jobs', { exact: true }).fill('5');
  await page.getByLabel('Extra member').fill('120');
  await page.getByLabel('CVs read').fill('200');
  await page.getByLabel('Evidence checks').fill('500');
  await page.getByRole('button', { name: 'Preview pricing card' }).click();
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByRole('status')).toContainText('Saved as a draft.');
  await page.goto('/ops/billing/plans');
  await page.getByRole('button', { name: `Put on sale: ${name}` }).click();
  const dialog = page.getByRole('dialog', { name: `Put ${name} on sale?` });
  await dialog.getByLabel('Reason').fill('Finance approved the pilot price');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${name} is on sale.` })).toBeVisible();
}

test('J0: the operator starts a Team subscription for a workspace after a preview, by keyboard', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const workspace = `Sample Logistics ${stamp}`;
  const plan = `Team ${stamp}`;
  await approvedWorkspace(`creator-${stamp}@example.com`, workspace);
  await signInOperator(page, PIA);
  await teamOnSale(page, plan);

  await page.goto('/ops/billing/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Create a subscription' })).toBeVisible();

  // Scenario: A workspace moves from trial to Team: find it by name, choose the plan, preview the server's invoice
  await page.getByLabel('Workspace', { exact: true }).fill(workspace);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('list', { name: 'Workspaces that match' }).getByRole('button', { name: workspace }).click();
  await expect(page.getByText(`Chosen: ${workspace}`)).toBeVisible();
  await choose(page.getByLabel('Plan', { exact: true }), { label: `${plan}, up to 10 members` });
  await expect(page.getByLabel('Members', { exact: true })).toHaveValue('10');
  await expect(page.getByText(`${plan} includes up to 10.`)).toBeVisible();
  await expect(page.getByLabel('Payment')).toContainText('Invoice, due in 30 days');
  await expect(page.getByLabel('VAT')).toContainText('UAE');
  // Scenario (AIV-P5-041): the panel shows the plan, then this customer's values; an agreed change needs a day and a reason
  const members = page.getByRole('row', { name: /^Members/ });
  await expect(members).toContainText('Plan limit 10');
  await expect(members).toContainText('From plan');
  await page.getByRole('button', { name: 'Agree a change to Client shortlist page' }).click();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByText('An agreed change needs the day it ends.')).toBeVisible();
  await page.getByLabel('Agreed until, for Client shortlist page').fill('2099-03-01');
  await page.getByLabel('Reason (required, kept in the audit log)').fill('Pilot agreement');
  await page.getByRole('button', { name: 'Preview', exact: true }).focus();
  await page.keyboard.press('Enter');
  const invoice = page.getByRole('term').locator('..').first();
  await expect(page.getByRole('heading', { level: 2, name: 'Preview: what happens when you confirm' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'First invoice' })).toBeVisible();
  await expect(page.getByText(`${plan}, monthly, 10 members`)).toBeVisible();
  await expect(page.getByText('AED 1,450', { exact: true })).toBeVisible();
  await expect(page.getByText('VAT at 5%')).toBeVisible();
  await expect(page.getByText('AED 72.50', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Total due \d{1,2} [A-Z][a-z]{2}$/)).toBeVisible();
  await expect(page.getByText('AED 1,522.50', { exact: true })).toBeVisible();
  await expect(page.getByText('No email is sent and no invoice is created yet.')).toBeVisible();
  await expect(invoice).toBeVisible();
  await expectAccessible(page);

  // Scenario: Confirm twice creates once: the form is replaced by the message, so there is no second click
  await page.getByRole('button', { name: 'Create subscription' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Subscription created.');
  await expect(page.getByRole('button', { name: 'Create subscription' })).toHaveCount(0);

  // Scenario: One subscription per workspace: the preview of a second one is refused beside the field, nothing created
  await page.goto('/ops/billing/new');
  await page.getByLabel('Workspace', { exact: true }).fill(workspace);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('list', { name: 'Workspaces that match' }).getByRole('button', { name: workspace }).click();
  await choose(page.getByLabel('Plan', { exact: true }), { label: `${plan}, up to 10 members` });
  await page.getByLabel('Reason (required, kept in the audit log)').fill('Pilot agreement');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByText('This workspace already has a subscription.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create subscription' })).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('J0: the operator gives a candidate account complimentary Plus: an end date and a reason are required', async ({
  page,
}) => {
  const stamp = `${Date.now()}`;
  // The workspace's creator is a synthetic identity user: its id is a real account id for the form.
  const { creatorUserId } = await approvedWorkspace(`creator-${stamp}@example.com`, `Sample Recruiting ${stamp}`);
  await signInOperator(page, PIA);
  await page.goto('/ops/billing/new');
  await page.locator('label', { hasText: 'A candidate' }).click();
  await expect(page.getByText('The account must already exist.')).toBeVisible();
  await page.getByLabel('Candidate account id').fill(creatorUserId);

  // Scenario: Complimentary Plus needs an end date and a reason
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByText('Complimentary plans always have an end date.', { exact: true }).nth(1)).toBeVisible();
  await page.getByLabel('Ends on').fill('2099-02-28');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByText('Reason (required, kept in the audit log). At least 10 characters.')).toBeVisible();

  await page.getByLabel('Reason (required, kept in the audit log)').fill('University partnership: graduate cohort');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  // Scenario: No candidate name in the console: the account is named by the end of its id
  await expect(page.getByText(`Plus is on for the account ending ${creatorUserId.slice(-4)} through`)).toBeVisible();
  // The console shows the operator's own email in its header; the candidate's is never on the page.
  await expect(page.locator('body')).not.toContainText(`creator-${stamp}@example.com`);
  await page.getByRole('button', { name: 'Create subscription' }).click();
  await expect(page.getByRole('status')).toContainText(`Plus is on for the account ending ${creatorUserId.slice(-4)}`);
  await expect(page.locator('body')).not.toContainText(creatorUserId);
  // The audit log names the account by the end of its id as well, never the whole id.
  await page.goto('/ops/audit');
  await expect(page.getByText(`Account ending ${creatorUserId.slice(-4)}`).first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText(creatorUserId);
});

test('Scenario: An account that does not exist is refused beside the field', async ({ page }) => {
  await signInOperator(page, PIA);
  await page.goto('/ops/billing/new');
  await page.locator('label', { hasText: 'A candidate' }).click();
  await page.getByLabel('Candidate account id').fill('0190d4a2-0000-7000-8000-0000000000ff');
  await page.getByLabel('Ends on').fill('2099-02-28');
  await page.getByLabel('Reason (required, kept in the audit log)').fill('University partnership: graduate cohort');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByRole('button', { name: 'Create subscription' }).click();
  await expect(page.getByText('No account has that id.')).toBeVisible();
});

// End to end only, not a mutation check: the refusal comes from several layers (the /ops layout, the /ops/billing layout,
// the page and billingConsole), so removing one still refuses. Each layer has its own mutation-checked unit test.
test('Scenario: Only operators: a workspace admin is refused on Create a subscription', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  const response = await page.goto('/ops/billing/new');
  expect(response?.status()).toBe(403);
  await expect(page.locator('body')).not.toContainText('Create a subscription');
});
