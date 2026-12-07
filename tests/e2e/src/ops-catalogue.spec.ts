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
/** A pack page's section: its competencies, or one region's hints. */
const section = (page: Page, heading: string) =>
  page.locator('main section').filter({ has: page.getByRole('heading', { level: 2, name: heading, exact: true }) });

/** Signed in as Pia, on a master data page: the overview, or `path` under it. */
async function openMasterData(page: Page, path = '') {
  await signIn(page, { email: PIA });
  const response = await page.goto(`/ops/master-data${path}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
}

test('Scenario: Every master data list is listed, each with its own table', async ({ page }) => {
  await openMasterData(page);
  await expect(page).toHaveTitle('Master data');
  await expect(
    page.getByRole('navigation', { name: 'Operations' }).getByRole('link', { name: 'Master data' }),
  ).toBeVisible();
  const lists = page.getByRole('table', { name: 'Master data' });
  for (const [name, count] of [
    ['Job types', '10'],
    ['Industry packs', '8'],
    ['Regions', '3'],
  ] as const)
    await expect(lists.getByRole('row').filter({ hasText: name })).toContainText(count);
  await lists.getByRole('link', { name: 'Job types' }).click();
  const jobTypes = page.getByRole('table', { name: 'Job types' }).locator('tbody tr');
  await expect(jobTypes).toHaveCount(10);
  await expect(jobTypes.filter({ hasText: 'Software engineering' })).toContainText(
    'Repositories, shipped products, code reviews',
  );
  await page
    .getByRole('navigation', { name: 'Master data lists' })
    .getByRole('link', { name: 'Industry packs' })
    .click();
  const packs = page.getByRole('table', { name: 'Industry packs' }).locator('tbody tr');
  await expect(packs).toHaveCount(8);
  for (const [i, name] of PACKS.entries()) await expect(packs.nth(i)).toContainText(name);
});

test('Scenario: A pack shows its competencies and regional hints, with no draft or publish', async ({ page }) => {
  await openMasterData(page, PAYMENTS);
  const row = entry(page, 'Idempotent payment APIs and retries');
  await expect(row).toContainText('Code with idempotency keys and retry tests');
  await row.getByText('Level guide').click();
  await expect(row).toContainText('Level 1 Has called a payment API and handled declines');
  await expect(row).toContainText('Level 3 needed');
  for (const region of ['Regional hints for the UAE', 'Regional hints for KSA', 'Regional hints for India'])
    await expect(section(page, region).locator('tbody tr').first()).toBeVisible();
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
  await page
    .getByRole('navigation', { name: 'Master data lists' })
    .getByRole('link', { name: 'Industry packs' })
    .focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/ops/master-data/industry-packs');
  await page.getByRole('link', { name: 'Payments and fintech' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Payments and fintech' })).toBeVisible();
  const name = 'Idempotent payment APIs and retries';
  await page.getByRole('button', { name: `Delete ${name}` }).focus();
  await page.keyboard.press('Enter');
  // Focus stays on the button; moving away cancels, so nothing is deleted.
  await expect(page.getByRole('button', { name: `Confirm delete ${name}` })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: `Delete ${name}` })).toBeVisible();
});

test('Scenario Outline: Fairness is enforced on save', async ({ page }) => {
  await openMasterData(page, '/regions');
  await page.getByRole('button', { name: 'Add a region' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a region' });
  await dialog.getByLabel('Key').fill('uae_r');
  await dialog.getByLabel('English label').fill('UAE residents');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'A region is a market whose rules a candidate can show skill in, never where someone lives or is from.',
  );
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(entry(page, 'UAE residents')).toHaveCount(0);
});

for (const theme of themes) {
  test(`axe passes on every master data page and a form (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    for (const path of ['', '/job-types', '/industry-packs', '/regions', '/evaluations', PAYMENTS]) {
      await openMasterData(page, path);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectAccessible(page);
    }
    await page.getByRole('button', { name: 'Edit Idempotent payment APIs and retries' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit competency' })).toBeVisible();
    await expectAccessible(page);
  });
}
