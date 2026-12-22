import { expect, test, type Page } from '@playwright/test';
import { mainOrigin } from '../playwright.config.ts';
import { expectAccessibleInBothThemes, expectKeyboardPath } from './a11y.ts';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P5-015, AIV-P2-135, AIV-P2-136 (ADR-012, ADR-013): master data at /ops/master-data, a hub of cards and one list
// page per list (AIV-P1-683: search, status, Add in the footer bar; AIV-P1-694: the shared Toolbar and Pager, 50 rows a page).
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
  // AIV-P1-720: the base catalogue's 34 job types (migration 0049). AIV-P1-483: the e2e setup publishes the three
  // leadership job types too (tools/seed/src/job-types.ts).
  await expect(cards.filter({ has: page.getByRole('link', { name: 'Job types' }) })).toContainText('37 entries');
  await expect(cards.filter({ has: page.getByRole('link', { name: 'Industry kits' }) })).toContainText(
    /8 kits · \d+ competencies/,
  );
  // Keyboard path: the whole card is one link, named by its title.
  await page.getByRole('link', { name: 'Job types', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/ops\/master-data\/job-types$/);
  // All 37 fit on one page of 50, so no pages show (the Skills scenario pages).
  const jobTypes = page.getByRole('table', { name: 'Job types' }).locator('tbody tr');
  await expect(jobTypes).toHaveCount(37);
  await expect(page.getByText('1–37 of 37', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Pages' })).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Search job types…' }).fill('software');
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

// AIV-P1-683: the whole hub card is its link, so a click on its count opens the list; the list searches as you type.
test('Scenario: The Skills card opens Skills, whose search finds a skill', async ({ page }) => {
  await openMasterData(page);
  const card = page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: 'Skills', exact: true }) });
  // A real press where the count is: the card's stretched link covers it, so Playwright's own click would refuse.
  const count = await card.getByText(/^\d+ entries$/).boundingBox();
  if (!count) throw new Error('The Skills card shows no count');
  await page.mouse.click(count.x + count.width / 2, count.y + count.height / 2);
  await expect(page).toHaveURL(/\/ops\/master-data\/skills$/);
  // 50 a page, with the shared pager: Previous page, "Page N of M", Next page.
  const skills = page.getByRole('table', { name: 'Skills' }).locator('tbody tr');
  await expect(skills).toHaveCount(50);
  const total = Number(/of (\d+)$/.exec((await page.getByText(/^1–50 of \d+$/).textContent()) ?? '')?.[1]);
  expect(total).toBeGreaterThan(50);
  const pages = page.getByRole('navigation', { name: 'Pages' });
  await expect(pages.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  await pages.getByRole('button', { name: 'Next page' }).click();
  await expect(pages.getByText(`Page 2 of ${Math.ceil(total / 50)}`)).toBeVisible();
  await expect(page.getByText(`51–${Math.min(100, total)} of ${total}`, { exact: true })).toBeVisible();
  // A search starts again at page 1.
  await page.getByRole('searchbox', { name: 'Search skills…' }).fill('pyth');
  await expect(page.getByText(/^1–\d+ of \d+$/)).toBeVisible();
  await expect(entry(page, 'Python')).toBeVisible();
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
    '/competencies/new',
    '/competencies/system_design_in_production/edit',
    '/skills',
    '/skills/new',
    '/skills/review',
  ]) {
    expect((await page.goto(`/ops/master-data${path}`))?.status()).toBe(403);
  }
});

const LEVEL_WORDS = [
  'Foundation (1 of 5)',
  'Developing (2 of 5)',
  'Proficient (3 of 5)',
  'Advanced (4 of 5)',
  'Expert (5 of 5)',
];

// AIV-P1-683: a competency is something evidence can show; the competency form refuses an employer under its name.
test('Scenario Outline: Fairness is enforced on save', async ({ page }) => {
  await openMasterData(page, '/competencies');
  await page.getByRole('link', { name: 'Add competency' }).click();
  await page.getByLabel('Name').fill('Ex-Big Four experience');
  await expect(page.getByLabel('Key')).toHaveValue('ex_big_four_experience');
  await page.getByLabel('Description').fill('Has worked at a large accounting firm.');
  await page.getByLabel('Evidence expected').fill('Employment history');
  for (const word of LEVEL_WORDS) await page.getByRole('textbox', { name: word }).fill(`${word} looks like this.`);
  await page.getByLabel('Reason for this version').fill('A competency for audit work');
  await page.getByRole('button', { name: 'Publish version' }).click();
  await expect(page.getByText('A competency is something evidence can show, never an employer.')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  // Nothing was saved, and leaving after typing asks first (AIV-P1-568).
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page
    .getByRole('dialog', { name: 'Leave without saving?' })
    .getByRole('button', { name: 'Discard changes' })
    .click();
  await expect(page).toHaveURL(/\/ops\/master-data\/competencies$/);
  await page.getByRole('searchbox', { name: 'Search' }).fill('Ex-Big Four');
  await expect(entry(page, 'Ex-Big Four experience')).toHaveCount(0);
});

// AIV-P1-683: the job type's default competencies must total 100%; the refusal is before anything is sent.
test('Scenario: Weights that total 95% refuse to publish, and leaving with changes asks first', async ({ page }) => {
  await openMasterData(page, '/job-types/software_engineering/edit');
  await expect(page.getByRole('heading', { level: 1, name: 'Edit job type' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Default competencies' });
  await expect(table.locator('tfoot')).toContainText('100%');
  const first = table.locator('tbody tr').first();
  const name = (await first.getByRole('link').textContent()) ?? '';
  const weight = Number((await first.locator('td').nth(1).textContent())?.replace('%', ''));
  await first.getByRole('button', { name: `Edit ${name}` }).click();
  const edit = page.getByRole('dialog', { name: `Edit ${name}` });
  await edit.getByRole('spinbutton', { name: 'Weight (%)' }).fill(String(weight - 5));
  await edit.getByRole('button', { name: 'Done' }).click();
  await expect(table.locator('tfoot')).toContainText('95%');
  await expect(page.getByRole('status').filter({ hasText: 'Unsaved changes' })).toBeVisible();
  await page.getByRole('button', { name: 'Publish version' }).click();
  await expect(table.getByText('Weights must total 100%.')).toBeVisible();
  // Focus goes to the table, the thing to fix.
  await expect(page.locator('[data-invalid]')).toBeFocused();
  await page.getByRole('link', { name: 'Job types' }).first().click();
  const leave = page.getByRole('dialog', { name: 'Leave without saving?' });
  await expect(leave).toBeVisible();
  await leave.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page).toHaveURL(/\/ops\/master-data\/job-types$/);
});

// AIV-P1-683: every editor in the frame of the owner's mockups, by keyboard, axe clean in light and dark.
test('Scenario Outline: Each editor reads in light and dark and works by keyboard', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, { email: PIA });
  for (const [path, title] of [
    ['/job-types/software_engineering/edit', 'Edit job type'],
    ['/competencies/system_design_in_production/edit', 'Edit competency'],
    ['/competencies/new', 'Add a competency'],
    ['/skills/prompt_design/edit', 'Edit skill'],
    ['/industry-packs/telecom/edit', 'Edit kit'],
    ['/industry-packs/telecom/competencies/0/edit', 'Edit competency'],
  ] as const) {
    await page.goto(`/ops/master-data${path}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Version history' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publish version' })).toBeVisible();
    await expectKeyboardPath(page);
    await expectAccessibleInBothThemes(page);
  }
});
