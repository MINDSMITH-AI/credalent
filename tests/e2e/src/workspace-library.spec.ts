import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';
import { choose } from './choose.ts';

// AIV-P1-559, journey J1: an admin adds a private skill to the workspace library, builds a job template from the platform
// catalogue and that skill, and a recruiter starts a job from it: the draft is filled in and nothing is approved. One
// two-workspace case: another workspace sees none of it, and its direct read of the skill is the 404 page. Roles,
// inheritance, the safety refusal and row-level security: tests/integration/src/workspace-library.test.ts. Synthetic cast
// only: Northwind Recruiting and Contoso Talent.

const stamp = Date.now();
const northwind = `library.admin.${stamp}@example.com`;
const contoso = `library.contoso.${stamp}@example.com`;
const SKILL = 'Northwind scoring rubric';
const COMPETENCY = 'Idempotent payment APIs and retries';
const TEMPLATE = `Applied AI engineer, Senior ${stamp}`;
let skillHref = '';

test.beforeAll(async () => {
  await approvedWorkspace(northwind, `Northwind Recruiting ${stamp}`);
  await approvedWorkspace(contoso, `Contoso Talent ${stamp}`);
});

test.describe.configure({ mode: 'serial' });

test('Scenario: Add a private skill, and it shows in the library marked as private', async ({ page }) => {
  await signIn(page, { email: northwind });
  await page.goto('/app/settings/library');
  await expect(page.getByRole('heading', { name: 'Workspace library', level: 1 })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Add a private skill' }).click();
  await page.getByLabel('Name', { exact: true }).fill(SKILL);
  await page.getByLabel('Key', { exact: true }).fill('northwind_scoring');
  await choose(page.getByLabel('Category', { exact: true }), 'method');
  await page.getByLabel('Description', { exact: true }).fill('Scores a panel interview on the Northwind sheet.');
  for (const level of [1, 2, 3, 4, 5]) {
    await page.locator(`#definition-level-${level}`).fill(`Level ${level} on the Northwind sheet.`);
  }
  await page.getByRole('button', { name: 'Save definition' }).click();

  await expect(page).toHaveURL(/\/app\/settings\/library$/);
  const row = page.getByRole('listitem').filter({ hasText: SKILL });
  await expect(row.getByText('Private to this workspace')).toBeVisible();
  skillHref = (await row.getByRole('link', { name: `Edit ${SKILL}` }).getAttribute('href')) ?? '';
  expect(skillHref).toMatch(/\/definition\/[0-9a-f-]{36}$/);
  // A platform skill offers Override and Extend only.
  const platform = page.getByRole('listitem').filter({ hasText: 'Platform' }).first();
  await expect(platform.getByRole('link', { name: /^Override / })).toBeVisible();
  await expect(platform.getByRole('button', { name: /^Remove / })).toHaveCount(0);
});

test('Scenario: Role template starts a job: the draft is filled in and nothing is approved', async ({ page }) => {
  await signIn(page, { email: northwind });
  await page.goto('/app/settings/library/templates/new');
  await page.getByLabel('Template name', { exact: true }).fill(TEMPLATE);
  await page.getByRole('button', { name: 'Add a competency' }).click();
  await choose(page.getByRole('combobox', { name: 'Competency 1', exact: true }), { label: COMPETENCY });
  await page.getByRole('textbox', { name: 'Weight of competency 1 in percent' }).fill('100');
  await page.getByRole('button', { name: 'Add a skill' }).click();
  await choose(page.getByRole('combobox', { name: 'Skill 1', exact: true }), {
    label: `${SKILL} (Private to this workspace)`,
  });
  await page.getByRole('button', { name: 'Save job template' }).click();
  await expect(page).toHaveURL(/\/app\/settings\/library$/);
  await expect(page.getByRole('listitem').filter({ hasText: TEMPLATE })).toContainText('1 competency, 1 skill');

  await page.goto('/app/jobs/new');
  await choose(page.getByLabel('Start from a job template'), { label: TEMPLATE });
  await page.getByRole('button', { name: 'Use its competencies' }).click();
  await expect(page.getByText(`Competencies filled in from the template ${TEMPLATE}.`)).toBeVisible();
  await expect(page.getByText(COMPETENCY).first()).toBeVisible();
  // The draft is only on the page: no job exists, and a person approves its scoring guide only after the recruiter saves it.
  await page.goto('/app/jobs');
  await expect(page.getByRole('link', { name: TEMPLATE })).toHaveCount(0);
});

test('Scenario: Two workspaces are isolated: Contoso sees no Northwind definition, and its direct read is a 404', async ({
  page,
}) => {
  await signIn(page, { email: contoso });
  await page.goto('/app/settings/library');
  await expect(page.getByRole('heading', { name: 'Workspace library', level: 1 })).toBeVisible();
  await expect(page.getByText(SKILL)).toHaveCount(0);
  await expect(page.getByText(TEMPLATE)).toHaveCount(0);
  const response = await page.goto(skillHref);
  expect(response?.status()).toBe(404);
});
