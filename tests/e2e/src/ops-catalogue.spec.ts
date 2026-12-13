import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P5-015, AIV-P2-135, AIV-P2-136 (ADR-012, ADR-013): master data at /ops/master-data, one table page per list.
// A save is live at once and permanent, and other specs read these lists, so nothing here saves anything that is
// accepted: the saves are in ops-catalogue-publish.spec.ts, on its own database. playwright.config.ts makes Pia
// Platform an operator. Synthetic people and catalogue text only (docs/00-product/personas.md).

const PIA = 'pia.platform@example.com';
const PACKS = [
  'Payments and fintech',
  'Banking and Islamic finance',
  'Healthcare',
  'E-commerce and marketplaces',
  'Logistics and mobility',
  'Government and public sector',
  'Telecom',
  'Energy and utilities',
];
const PAYMENTS = '/industry-packs/payments_fintech';

/** A table row on the page, by the exact name in its first cell. */
const entry = (page: Page, name: string) =>
  page.locator('main tbody tr').filter({ has: page.locator('td:first-child').getByText(name, { exact: true }) });
/** Signed in as Pia, on a master data page: the overview, or `path` under it. */
async function openMasterData(page: Page, path = '') {
  await signIn(page, { email: PIA });
  const response = await page.goto(`/ops/master-data${path}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
}

test('Scenario: Every master data list is listed, each with its own table', async ({ page }) => {
  await openMasterData(page);
  await expect(page).toHaveTitle('Competency library · Credalent operations');
  await expect(
    page.getByRole('navigation', { name: 'Operations' }).getByRole('link', { name: 'Competency library' }),
  ).toBeVisible();
  const lists = page.getByRole('table', { name: 'Competency library' });
  for (const [name, count] of [
    // AIV-P1-483: the e2e setup publishes the three leadership job types (tools/seed/src/job-types.ts).
    ['Job types', '13'],
    ['Industry kits', '8'],
  ] as const)
    await expect(lists.getByRole('row').filter({ hasText: name })).toContainText(count);
  await lists.getByRole('link', { name: 'Job types' }).click();
  const jobTypes = page.getByRole('table', { name: 'Job types' }).locator('tbody tr');
  await expect(jobTypes).toHaveCount(13);
  await expect(jobTypes.filter({ hasText: 'Software engineering' })).toContainText(
    'Repositories, shipped products, code reviews',
  );
  await page
    .getByRole('navigation', { name: 'Master data lists' })
    .getByRole('link', { name: 'Industry kits' })
    .click();
  const packs = page.getByRole('table', { name: 'Industry kits' }).locator('tbody tr');
  await expect(packs).toHaveCount(8);
  for (const [i, name] of PACKS.entries()) await expect(packs.nth(i)).toContainText(name);
});

test('Scenario: A pack shows its competencies only, with no draft or publish', async ({ page }) => {
  await openMasterData(page, PAYMENTS);
  const row = entry(page, 'Idempotent payment APIs and retries');
  await expect(row).toContainText('Code with idempotency keys and retry tests');
  await row.getByText('Level guide').click();
  await expect(row).toContainText('Level 1 Has called a payment API and handled declines');
  await expect(row).toContainText('Level 3 needed');
  // AIV-P2-137: no regional hints, and no Regions list.
  await expect(page.getByRole('heading', { name: /Regional hints/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Regions' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /draft|publish/i })).toHaveCount(0);
});

// SAFETY: mutation check: removed `await platformOperator()` from the /ops layout and the master data page -> this test failed (200)
test('Scenario: Non-operators are refused', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com' });
  const response = await page.goto('/ops/master-data');
  expect(response?.status()).toBe(403);
  await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toBeVisible();
  expect(await response?.text()).not.toMatch(/Payments and fintech|Job types/);
});

test('every old catalogue address redirects permanently, query string kept', async ({ page }) => {
  await signIn(page, { email: PIA });
  for (const [old, next] of [
    ['/ops/catalogue', '/ops/master-data'],
    ['/ops/catalogue/versions', '/ops/master-data/versions'],
    ['/ops/catalogue/versions/1', '/ops/master-data/versions/1'],
    ['/ops/catalogue/versions?page=2', '/ops/master-data/versions?page=2'],
  ] as const) {
    const response = await page.request.get(old, { maxRedirects: 0 });
    expect([response.status(), response.headers()['location']]).toEqual([308, next]);
  }
});

test('the keyboard path: from the lists into a pack, then Delete asks once more', async ({ page }) => {
  await openMasterData(page);
  await page.getByRole('table', { name: 'Competency library' }).getByRole('link', { name: 'Industry kits' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/ops/master-data/industry-packs');
  await page.getByRole('link', { name: 'Payments and fintech' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Payments and fintech' })).toBeVisible();
  const name = 'Idempotent payment APIs and retries';
  await page.getByRole('button', { name: `Retire ${name}` }).focus();
  await page.keyboard.press('Enter');
  // Focus stays on the button; moving away cancels, so nothing is deleted.
  await expect(page.getByRole('button', { name: `Confirm retire ${name}` })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: `Retire ${name}` })).toBeVisible();
});

test('Scenario Outline: Fairness is enforced on save', async ({ page }) => {
  await openMasterData(page, '/job-types');
  await page.getByRole('button', { name: 'Add a job type' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a job type' });
  await dialog.getByLabel('Key').fill('cloud_security');
  await dialog.getByLabel('English label').fill('Cloud security');
  await dialog.getByLabel('Evidence that counts').fill('Cloud security reviews and fixed misconfigurations');
  for (const [i, starter] of ['Cloud IAM', 'Network policy', 'Audit logging', 'Ex-Big Four experience'].entries())
    await dialog.getByLabel(`Starter competency ${i + 1}`).fill(starter);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('A competency is something evidence can show, never an employer.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(entry(page, 'Cloud security')).toHaveCount(0);
});

for (const theme of themes) {
  test(`axe passes on every master data page and a form (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    for (const path of ['', '/job-types', '/industry-packs', '/evaluations', PAYMENTS]) {
      await openMasterData(page, path);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectAccessible(page);
    }
    await page.getByRole('button', { name: 'Edit Idempotent payment APIs and retries' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit competency' })).toBeVisible();
    await expectAccessible(page);
  });
}
