import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn, signInOperator } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { PIA } from './workspaces.ts';
import { choose as chooseOption } from './choose.ts';

// AIV-P5-027: the operator console's Plans and pricing at /ops/billing/plans and Create a plan at
// /ops/billing/plans/new (artboards 2.4 and 2.6). Each run saves its own stamped synthetic plans, so a reused local
// database works; money, audit and the database's refusals are proven in
// tests/integration/src/plans.test.ts. The pilot's 404 is in pilot-mode.pilot.spec.ts. Synthetic names only.
// AIV-P5-040: the features of a workspace plan (the Features section of the form and the comparison table below the
// plans), read from the seeded feature master of 17 features.

// A plan's row of the plans table: the comparison table's header row names the plan too, but it has no cells.
const row = (page: Page, name: string) =>
  page
    .getByRole('row')
    .filter({ hasText: name })
    .filter({ has: page.getByRole('cell') });
const choose = (page: Page, name: string) => page.locator('label', { hasText: name }).click();
// A segment of a segmented control: its radio is visually hidden, so the click goes to its label.
const pick = (group: Locator, word: string) => group.locator('label', { hasText: word }).click();
// What a plan's column says on the comparison table for one feature.
const cellOf = async (page: Page, plan: string, feature: string) => {
  const table = page.getByRole('table', { name: 'What each workspace plan includes' });
  const column = (await table.getByRole('columnheader').allTextContents()).indexOf(plan);
  expect(column).toBeGreaterThan(-1);
  return table
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: feature, exact: true }) })
    .getByRole('cell')
    .nth(column);
};

test('J0: the operator drafts a candidate plan after a preview, puts it on sale with a reason, by keyboard', async ({
  page,
}) => {
  const name = `Plus for graduates ${Date.now()}`;
  await signInOperator(page, PIA);

  await page.goto('/ops/billing/plans');
  await expect(page.getByRole('heading', { level: 1, name: 'Plans and pricing' })).toBeVisible();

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
  await expect(page.getByLabel('Members included', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Preview pricing card' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('AED 29', { exact: true })).toBeVisible();
  await expect(page.getByText('a month, VAT included', { exact: true })).toBeVisible();
  await expect(page.getByText('Nobody can buy a draft until you put it on sale.')).toBeVisible();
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
  await dialog.getByRole('button', { name: 'Confirm' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: `${name} is on sale.` })).toBeVisible();
  await expect(row(page, name)).toContainText('On sale');
  await expect(row(page, name).getByRole('button')).toHaveCount(0);
  await expect(row(page, name).getByRole('link', { name: `Edit ${name}` })).toHaveCount(0);
  await expectAccessible(page);
});

test('J0: a private workspace plan is saved and listed as Private', async ({ page }) => {
  const name = `Enterprise ${Date.now()}`;
  await signInOperator(page, PIA);
  await page.goto('/ops/billing/plans/new');
  await page.getByLabel('Plan name').fill(name);
  await page.getByLabel('One-line description').fill('Large employers with their own terms.');
  await page.getByLabel('Price in AED').fill('0');
  await chooseOption(page.getByLabel('Billing period'), 'monthly_and_yearly');
  await page.getByLabel('Yearly price in AED').fill('0');
  await page.getByLabel('Members included', { exact: true }).fill('100');
  await page.getByLabel('Live jobs', { exact: true }).fill('100');
  await chooseOption(page.getByLabel('Visibility'), 'private');
  // Scenario: The Features section reads the master: a number for a quota, Off, On and Add-on for a switch, Off and On only for one that cannot be sold apart
  await expect(page.getByText('Features, from the feature master')).toBeVisible();
  await expect(page.getByLabel('Members', { exact: true })).toHaveCount(0);
  const sso = page.getByRole('radiogroup', { name: 'Microsoft single sign-on' });
  await expect(sso.getByRole('radio')).toHaveCount(2);
  const live = page.getByRole('radiogroup', { name: 'Live interview assistant' });
  await expect(live.getByRole('radio')).toHaveCount(3);
  await page.getByLabel('CVs read').fill('200');
  await expect(page.getByRole('radiogroup', { name: 'Outlook folder' }).getByRole('radio')).toHaveCount(2);
  await pick(page.getByRole('radiogroup', { name: 'Email address per job' }), 'On');
  await page.getByLabel('Evidence checks').fill('5000');
  // Scenario: An operator sets overage on a draft plan (AIV-P5-081): the price shows only once checks are sold above it
  await expect(page.getByLabel('Price of one check above it, in AED')).toHaveCount(0);
  await pick(page.getByRole('radiogroup', { name: 'Above the quota' }), 'Sold above it');
  await page.getByLabel('Price of one check above it, in AED').fill('5');
  await expect(page.getByText('Above it, AED 5 each.')).toBeVisible();
  await expectAccessible(page);
  // Scenario: Save the plan's features: by keyboard, an arrow key moves a segmented control from Off to On
  await sso.getByRole('radio', { name: 'Off' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(sso.getByRole('radio', { name: 'On' })).toBeChecked();
  await pick(live, 'Add-on');
  await page.getByLabel('Add-on price in AED a month').fill('300');
  await page.getByRole('button', { name: 'Preview pricing card' }).click();
  await expect(page.getByText('100 members · 100 live jobs · 4 features')).toBeVisible();
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByRole('status')).toContainText('Saved as a draft.');
  await page.goto('/ops/billing/plans');
  await expect(row(page, name)).toContainText('Private');
  await expect(row(page, name)).toContainText('100 members · 100 live jobs');
  // Scenario: The pricing matrix reads stored values
  await expect(page.getByRole('heading', { level: 2, name: 'What each workspace plan includes' })).toBeVisible();
  await expect(await cellOf(page, name, 'Members')).toHaveText('100');
  await expect(await cellOf(page, name, 'Evidence checks')).toHaveText('5,000 · Above it, AED 5 each.');
  await expect(await cellOf(page, name, 'CVs read')).toHaveText('200');
  await expect(await cellOf(page, name, 'Email address per job')).toHaveText('Included');
  await expect(await cellOf(page, name, 'Outlook folder')).toHaveText('Not included');
  await expect(await cellOf(page, name, 'Microsoft single sign-on')).toHaveText('Included');
  await expect(await cellOf(page, name, 'Custom domain')).toHaveText('Not included');
  await expect(await cellOf(page, name, 'Live interview assistant')).toHaveText('Add-on');
  await expectAccessible(page);
});

test('Scenario Outline: A plan with a wrong field is refused beside it, with nothing saved', async ({ page }) => {
  await signInOperator(page, PIA);
  await page.goto('/ops/billing/plans/new');
  await page.getByLabel('Plan name').fill('Synthetic refusal');
  await page.getByLabel('One-line description').fill('Never saved.');
  await page.getByLabel('Price in AED').fill('twenty nine');
  await page.getByLabel('Members included', { exact: true }).fill('3');
  await page.getByLabel('Live jobs', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Preview pricing card' }).click();
  await expect(page.getByText('Enter a price of 0 or more, such as 750 or 29.50.')).toBeVisible();
  await expect(page.getByLabel('Price in AED')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Save as draft' })).toHaveCount(0);
});

test('Scenario Outline: A feature value of the wrong kind is refused beside that feature, with nothing saved', async ({
  page,
}) => {
  await signInOperator(page, PIA);
  await page.goto('/ops/billing/plans/new');
  await page.getByLabel('Plan name').fill('Synthetic feature refusal');
  await page.getByLabel('One-line description').fill('Never saved.');
  await page.getByLabel('Price in AED').fill('100');
  await page.getByLabel('Members included', { exact: true }).fill('3');
  await page.getByLabel('Live jobs', { exact: true }).fill('5');
  // AIV-P2-176: CVs read suggests no number, and left empty it is refused.
  await expect(page.getByLabel('CVs read')).toHaveValue('');
  await page.getByRole('button', { name: 'Preview pricing card' }).click();
  await expect(page.getByLabel('CVs read')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Save as draft' })).toHaveCount(0);
  await page.getByLabel('CVs read').fill('10');
  for (const [value, message] of [
    ['-1', 'Enter 0 or more.'],
    ['lots', 'Enter a number.'],
  ] as const) {
    await page.getByLabel('Evidence checks').fill(value);
    await page.getByRole('button', { name: 'Preview pricing card' }).click();
    await expect(page.getByText(message)).toBeVisible();
    await expect(page.getByLabel('Evidence checks')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('button', { name: 'Save as draft' })).toHaveCount(0);
  }
  await page.getByLabel('Evidence checks').fill('10');
  await pick(page.getByRole('radiogroup', { name: 'Live interview assistant' }), 'Add-on');
  await page.getByRole('button', { name: 'Preview pricing card' }).click();
  await expect(page.getByText('Enter the add-on price in AED, such as 300.')).toBeVisible();
});

// AIV-P5-076 and AIV-P5-077: one journey. Creates the Trial and Enterprise plans, then edits the Trial draft.
test('J0: a free trial and a plan by agreement are listed, and a draft is edited after a preview, by keyboard', async ({
  page,
}) => {
  const trial = `Trial ${Date.now()}`;
  const agreed = `Agreed ${Date.now()}`;
  await signInOperator(page, PIA);
  for (const [name, pricing] of [
    [trial, 'free_trial'],
    [agreed, 'by_agreement'],
  ] as const) {
    await page.goto('/ops/billing/plans/new');
    await page.getByLabel('Plan name').fill(name);
    await page.getByLabel('One-line description').fill('Synthetic plan.');
    await chooseOption(page.getByLabel('Price', { exact: true }), pricing);
    await expect(page.getByLabel('Price in AED')).toHaveCount(0);
    await expect(page.getByLabel('Extra member')).toHaveCount(0);
    if (pricing === 'free_trial') {
      await page.getByLabel('Members included', { exact: true }).fill('3');
      await page.getByLabel('Live jobs', { exact: true }).fill('2');
    } else {
      await page.getByRole('checkbox', { name: 'Unlimited: Members included' }).check();
      await page.getByRole('checkbox', { name: 'Unlimited: Live jobs' }).check();
    }
    await page.getByLabel('CVs read').fill('10');
    await page.getByLabel('Evidence checks').fill('10');
    await page.getByRole('button', { name: 'Preview pricing card' }).click();
    // In the card only: the Price list's option reads the same words.
    await expect(
      page
        .getByRole('region', { name: 'Preview: how it appears to buyers' })
        .getByText(pricing === 'free_trial' ? 'Free for 14 days' : 'By agreement, invoiced yearly', { exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Save as draft' }).click();
    await expect(page.getByRole('status')).toContainText('Saved as a draft.');
  }

  await page.goto('/ops/billing/plans');
  await expect(row(page, trial)).toContainText('Free14 days');
  await expect(row(page, trial)).toContainText('3 members · 2 live jobs');
  await expect(row(page, agreed)).toContainText('By agreementinvoiced yearly');
  await expect(row(page, agreed)).toContainText('Any number of members · unlimited jobs');

  const editLink = row(page, trial).getByRole('link', { name: `Edit ${trial}` });
  await editLink.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: `Edit ${trial}` })).toBeVisible();
  await expect(page).toHaveURL(/\/ops\/billing\/plans\/[0-9a-f-]{36}\/edit$/);
  await page.getByLabel('Live jobs', { exact: true }).fill('8');
  await page.getByLabel('Reason').fill('Finance asked for eight live jobs');
  await page.getByRole('button', { name: 'Preview pricing card' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Live jobs: 2 → 8')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save changes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Changes saved.');
  await page.goto('/ops/billing/plans');
  await expect(row(page, trial)).toContainText('3 members · 8 live jobs');
});

// End to end only, not a mutation check: the refusal comes from several layers (the /ops layout, the /ops/billing layout,
// each page and billingConsole), so removing one still refuses. Each layer has its own mutation-checked unit test.
test('Scenario: Only operators: a workspace admin is refused on every plan page', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  for (const path of [
    '/ops/billing/plans',
    '/ops/billing/plans/new',
    '/ops/billing/plans/0190d4a2-0000-7000-8000-00000000b001/edit',
  ]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(403);
    await expect(page.locator('body')).not.toContainText('Plans and pricing');
  }
});
