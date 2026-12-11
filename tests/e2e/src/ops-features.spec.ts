import { expect, test, type Page } from '@playwright/test';
import { signIn, signInOperator } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';
import { PIA } from './workspaces.ts';

// AIV-P5-039: the operator console's feature master at /ops/billing/features (artboard 5.1). Each run adds its own
// stamped synthetic feature, so a reused local database works and light and dark run side by side; the seeded list's
// exact counts are proven in tests/integration/src/feature-master.test.ts. The pilot's 404 is in
// pilot-mode.pilot.spec.ts. Synthetic names only.

const row = (page: Page, key: string) => page.getByRole('row').filter({ hasText: key });

for (const theme of themes) {
  test(`J0: the operator adds a feature after a preview, renames it, by keyboard, and the key stays (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    const stamp = `${theme}${Date.now()}`;
    const key = `interviews.transcripts${stamp}`;
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signInOperator(page, PIA);

    // Scenario: The list shows the seeded master
    await page.goto('/ops/billing/features');
    await expect(page.getByRole('heading', { level: 1, name: 'Feature master' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const tile of ['features', 'plans use them', 'add-ons', 'routes guarded'])
      await expect(page.getByText(tile, { exact: true })).toBeVisible();
    await expect(row(page, 'evidence.checks')).toContainText('Monthly quota');
    await expect(row(page, 'evidence.checks')).toContainText('POST /api/evidence/check');
    await expect(row(page, 'core.members')).toContainText('Members');
    await expect(row(page, 'core.jobs')).toContainText('Live jobs');
    await expect(page.locator('body')).not.toContainText(/Recruiter seats|Open jobs|data\.location/);
    await expectAccessible(page);

    // Scenario: Add a feature after a preview
    const add = page.getByRole('button', { name: 'Add a feature' });
    await add.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Add this feature?' });
    await dialog.getByLabel('Label').fill('Interview transcripts');
    await dialog.getByLabel('Key').fill(key);
    await dialog.getByLabel('Group').selectOption('interviews');
    await dialog.getByLabel('Type').selectOption('on_off');
    await dialog.getByLabel('Routes it guards').fill('/interviews/:id');
    await expect(dialog.getByRole('region', { name: 'Preview' })).toContainText(key);
    await expect(row(page, key)).toHaveCount(0); // nothing saved yet
    await dialog.getByLabel('Reason').fill('New paid feature');
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Confirm' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(row(page, key)).toContainText('Interview transcripts');
    await expect(row(page, key)).toContainText('On or off');

    // Scenario: Renaming changes the label only
    const edit = row(page, key).getByRole('button', { name: 'Edit Interview transcripts' });
    await edit.focus();
    await page.keyboard.press('Enter');
    const editor = page.getByRole('dialog', { name: 'Edit Interview transcripts?' });
    await expect(editor.getByLabel('Key')).toBeDisabled();
    await editor.getByLabel('Label').fill('Meeting transcripts');
    await editor.getByLabel('Reason').fill('One name per thing');
    await editor.getByRole('button', { name: 'Confirm' }).click();
    await expect(editor).toBeHidden();
    await expect(row(page, key)).toContainText('Meeting transcripts');
    await expect(row(page, key)).toContainText(key);
    await expectAccessible(page);
  });
}

test('Scenario Outline: Invalid features are refused, with nothing saved', async ({ page }) => {
  await signInOperator(page, PIA);
  await page.goto('/ops/billing/features');
  const open = async () => {
    await page.getByRole('button', { name: 'Add a feature' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add this feature?' });
    await dialog.getByLabel('Label').fill('Synthetic feature');
    await dialog.getByLabel('Group').selectOption('core');
    await dialog.getByLabel('Routes it guards').fill('/x');
    await dialog.getByLabel('Reason').fill('Checking the refusal');
    return dialog;
  };

  let dialog = await open();
  await dialog.getByLabel('Key').fill('core.members');
  await dialog.getByLabel('Type').selectOption('limit');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog.getByText('This key is already in the master.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  dialog = await open();
  await dialog.getByLabel('Key').fill('Core Seats');
  await dialog.getByLabel('Type').selectOption('limit');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog.getByText('Use lower case words joined by a dot.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  dialog = await open();
  await dialog.getByLabel('Key').fill('core.synthetic');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog.getByText('Choose a type.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(row(page, 'core.synthetic')).toHaveCount(0);
});

// End to end only, not a mutation check: the refusal comes from several layers (the /ops layout, the /ops/billing layout,
// the page and billingConsole), so removing one still refuses. Each layer has its own mutation-checked unit test (billing/layout.test.tsx,
// features/page.test.tsx, server/operator.test.ts); even all three together still leave the /ops layout's 403, which this spec shows.
// (mutation run: all three removed -> this test still passed, so no SAFETY claim is made here)
test('Scenario: Only operators reach the feature master: a workspace admin is refused', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  const response = await page.goto('/ops/billing/features');
  expect(response?.status()).toBe(403);
  await expect(page.locator('body')).not.toContainText('core.members');
});
