import { expect, test, type Page } from '@playwright/test';
import { signIn, signInOperator } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';
import { PIA } from './workspaces.ts';

// AIV-P5-027: the operator console's Plans and pricing at /ops/billing/plans and Create a plan at
// /ops/billing/plans/new (artboards 2.4 and 2.6). Each run saves its own stamped synthetic plans, so a reused local
// database works and light and dark run side by side; money, audit and the database's refusals are proven in
// tests/integration/src/plans.test.ts. The pilot's 404 is in pilot-mode.pilot.spec.ts. Synthetic names only.

const row = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });
const choose = (page: Page, name: string) => page.locator('label', { hasText: name }).click();

for (const theme of themes) {
  test(`J0: the operator drafts a candidate plan after a preview, puts it on sale with a reason, by keyboard (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    const name = `Plus for graduates ${theme}${Date.now()}`;
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signInOperator(page, PIA);

    await page.goto('/ops/billing/plans');
    await expect(page.getByRole('heading', { level: 1, name: 'Plans and pricing' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);

    // Scenario: Create a candidate plan as a draft
    const create = page.getByRole('link', { name: 'Create plan' });
    await create.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Create a plan' })).toBeVisible();
    await choose(page, 'Candidates');
    await page.getByLabel('Plan name').fill(name);
    await page.getByLabel('One-line description').fill('Plus at a lower price for your first year after graduating.');
    await page.getByLabel('Price in AED').fill('29');
    // Scenario: Ranking independence is fixed
    await expect(page.getByText('Fixed for every plan')).toBeVisible();
    await expect(page.getByLabel('Members included')).toHaveCount(0);
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Preview pricing card' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('AED 29', { exact: true })).toBeVisible();
    await expect(page.getByText('a month, VAT included', { exact: true })).toBeVisible();
    await expect(page.getByText('Nobody can buy a draft until you put it on sale.')).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Save as draft' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText('Saved as a draft.');
    await page.getByRole('link', { name: 'See it in Plans and pricing' }).click();

    await choose(page, 'Candidate plans');
    await expect(row(page, name)).toContainText('Draft');
    await expect(row(page, name)).toContainText('AED 29');
    await expect(row(page, name)).toContainText('a month, VAT included');

    // Scenario: Put on sale needs a reason
    const putOnSale = row(page, name).getByRole('button', { name: `Put on sale: ${name}` });
    await putOnSale.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: `Put ${name} on sale?` });
    await expect(dialog.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    await dialog.getByLabel('Reason').fill('Finance approved AED 29');
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Confirm' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: `${name} is on sale.` })).toBeVisible();
    await expect(row(page, name)).toContainText('On sale');
    await expect(row(page, name).getByRole('button')).toHaveCount(0);
    await expectAccessible(page);
  });

  test(`J0: a private workspace plan is saved and listed as Private (${theme})`, async ({ page, context, baseURL }) => {
    const name = `Enterprise ${theme}${Date.now()}`;
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signInOperator(page, PIA);
    await page.goto('/ops/billing/plans/new');
    await page.getByLabel('Plan name').fill(name);
    await page.getByLabel('One-line description').fill('Large employers with their own terms.');
    await page.getByLabel('Price in AED').fill('0');
    await page.getByLabel('Billing period').selectOption('monthly_and_yearly');
    await page.getByLabel('Yearly price in AED').fill('0');
    await page.getByLabel('Members included').fill('100');
    await page.getByLabel('Live jobs', { exact: true }).fill('100');
    await page.getByLabel('Visibility').selectOption('private');
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Preview pricing card' }).click();
    await page.getByRole('button', { name: 'Save as draft' }).click();
    await expect(page.getByRole('status')).toContainText('Saved as a draft.');
    await page.goto('/ops/billing/plans');
    await expect(row(page, name)).toContainText('Private');
    await expect(row(page, name)).toContainText('100 members · 100 live jobs');
  });
}

test('Scenario Outline: A plan with a wrong field is refused beside it, with nothing saved', async ({ page }) => {
  await signInOperator(page, PIA);
  await page.goto('/ops/billing/plans/new');
  await page.getByLabel('Plan name').fill('Synthetic refusal');
  await page.getByLabel('One-line description').fill('Never saved.');
  await page.getByLabel('Price in AED').fill('twenty nine');
  await page.getByLabel('Members included').fill('3');
  await page.getByLabel('Live jobs', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Preview pricing card' }).click();
  await expect(page.getByText('Enter an amount in AED, such as 750 or 29.50.')).toBeVisible();
  await expect(page.getByLabel('Price in AED')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Save as draft' })).toHaveCount(0);
  await expectAccessible(page);
});

// End to end only, not a mutation check: the refusal comes from several layers (the /ops layout, the /ops/billing layout,
// each page and billingConsole), so removing one still refuses. Each layer has its own mutation-checked unit test.
test('Scenario: Only operators: a workspace admin is refused on both plan pages', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  for (const path of ['/ops/billing/plans', '/ops/billing/plans/new']) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(403);
    await expect(page.locator('body')).not.toContainText('Plans and pricing');
  }
});
