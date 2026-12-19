import { expect, test, type Page } from '@playwright/test';
import { mainOrigin } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P5-015, AIV-P2-135, AIV-P2-136 (ADR-012, ADR-013): master data at /ops/master-data, a hub of cards and one list
// page per list (AIV-P1-683: search, status, ten rows a page, Add in the footer bar).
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

test('Scenario: Every master data list is a card on the hub, each opening its own list', async ({ page }) => {
  await openMasterData(page);
  await expect(
    page.getByRole('navigation', { name: 'Operations' }).getByRole('link', { name: 'Master data' }),
  ).toBeVisible();
  const cards = page.getByRole('main').getByRole('listitem');
  // AIV-P1-483: the e2e setup publishes the three leadership job types (tools/seed/src/job-types.ts).
  await expect(cards.filter({ has: page.getByRole('link', { name: 'Job types' }) })).toContainText('13 entries');
  await expect(cards.filter({ has: page.getByRole('link', { name: 'Industry kits' }) })).toContainText(
    /8 kits · \d+ competencies/,
  );
  // Keyboard path: the whole card is one link, named by its title.
  await page.getByRole('link', { name: 'Job types', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/ops\/master-data\/job-types$/);
  const jobTypes = page.getByRole('table', { name: 'Job types' }).locator('tbody tr');
  await expect(jobTypes).toHaveCount(10);
  await expect(page.getByText('Showing 1–10 of 13 job types')).toBeVisible();
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: 'Page 2' }).click();
  await expect(jobTypes).toHaveCount(3);
  await expect(page.getByText('Showing 11–13 of 13 job types')).toBeVisible();
  // A search starts again at page 1.
  await page.getByRole('searchbox', { name: 'Search' }).fill('software');
  await expect(entry(page, 'Software engineering')).toContainText('software_engineering');
  await expect(page.getByRole('link', { name: 'Add job type' })).toHaveAttribute(
    'href',
    '/ops/master-data/job-types/new',
  );
  await page.getByRole('link', { name: 'Master data', exact: true }).last().click();
  await page.getByRole('link', { name: 'Industry kits', exact: true }).click();
  const packs = page.getByRole('table', { name: 'Industry kits' }).locator('tbody tr');
  await expect(packs).toHaveCount(8);
  for (const [i, name] of PACKS.entries()) await expect(packs.nth(i)).toContainText(name);
  await expectAccessible(page);
});

test('Scenario: The hub and a list read in light and dark', async ({ page, context }) => {
  for (const theme of ['light', 'dark']) {
    await context.addCookies([{ name: 'theme', value: theme, url: mainOrigin }]);
    await openMasterData(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    await page.goto('/ops/master-data/skills');
    await expect(page.getByRole('heading', { level: 1, name: 'Skills' })).toBeVisible();
    // Keyboard path: search, then the status filter, by Tab.
    await page.getByRole('searchbox', { name: 'Search' }).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('combobox', { name: 'Status' })).toBeFocused();
    await expect(page.getByRole('link', { name: 'Add skill' })).toBeVisible();
    await expectAccessible(page);
  }
});

// SAFETY: mutation check: removed `await platformOperator()` from the /ops layout and the master data page -> this test failed (200)
test('Scenario: Non-operators are refused', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com' });
  const response = await page.goto('/ops/master-data');
  expect(response?.status()).toBe(403);
  await expect(
    page.getByRole('heading', { level: 1, name: 'This area is for Credalent’s platform team.' }),
  ).toBeVisible();
  expect(await response?.text()).not.toMatch(/Payments and fintech|Job types/);
  // AIV-P1-568: the record forms are refused the same way; so are the Skills library and its review queue (AIV-P1-558).
  for (const path of [
    '/job-types/new',
    '/industry-packs/new',
    '/industry-packs/telecom/competencies/new',
    '/skills',
    '/skills/new',
    '/skills/review',
  ]) {
    expect((await page.goto(`/ops/master-data${path}`))?.status()).toBe(403);
  }
});

test('Scenario Outline: Fairness is enforced on save', async ({ page }) => {
  await openMasterData(page, '/job-types');
  await page.getByRole('link', { name: 'Add job type' }).click();
  await page.getByLabel('Key').fill('cloud_security');
  await page.getByLabel('English label').fill('Cloud security');
  await page.getByLabel('Evidence that counts').fill('Cloud security reviews and fixed misconfigurations');
  for (const [i, starter] of ['Cloud IAM', 'Network policy', 'Audit logging', 'Ex-Big Four experience'].entries())
    await page.getByLabel(`Starter competency ${i + 1}`).fill(starter);
  await page.getByLabel('Reason for this version').fill('A cloud security job type');
  await page.getByRole('button', { name: 'Publish version' }).click();
  await expect(page.getByText('A competency is something evidence can show, never an employer.')).toBeVisible();
  // Nothing was saved, and leaving after typing asks first (AIV-P1-568).
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page
    .getByRole('dialog', { name: 'Leave without saving?' })
    .getByRole('button', { name: 'Discard changes' })
    .click();
  await expect(page).toHaveURL(/\/ops\/master-data\/job-types$/);
  await expect(entry(page, 'Cloud security')).toHaveCount(0);
});
