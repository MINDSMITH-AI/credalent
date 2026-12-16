import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-007 J1 step 3, Add a job step 1 (seed.ts: Alex at Demo Hiring Co with hiring owner "Head of Engineering" and
// interviewer Rami; Nadia Freelance has no hiring owner).

const open = async (page: Page, email = 'alex@example.com') => {
  await signIn(page, { email });
  await page.goto('/app/jobs/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Add a job' })).toBeVisible();
};
const draft = (page: Page) => page.getByRole('button', { name: 'Draft competencies' });

test('J1: fill step 1 for Senior AI Engineer from the keyboard', async ({ page }) => {
  await open(page);
  await expectAccessible(page);

  // R-JobNew: the title comes first, then the job type.
  await page.getByLabel('Job title').focus();
  await page.keyboard.type('Senior AI Engineer');
  await page.keyboard.press('Tab');
  const jobType = page.getByLabel('Job type');
  await expect(jobType).toBeFocused();
  await jobType.selectOption({ label: 'AI and LLM engineering' });
  // AIV-P1-556: the role sits in its family's group; the seniority is a track, then one of its own levels.
  await expect(jobType.locator('optgroup[label="AI and LLM engineering"] option')).toHaveText([
    'AI and LLM engineering',
  ]);
  await page.keyboard.press('Tab');
  const track = page.getByLabel('Seniority track');
  await expect(track).toBeFocused();
  await track.selectOption({ label: 'Management' });
  const level = page.getByLabel('Seniority', { exact: true });
  await expect(level.locator('option:not([disabled])')).toHaveText(['Lead', 'Manager', 'Senior manager', 'Director']);
  await track.selectOption({ label: 'Individual contributor' });
  await expect(level.locator('option:not([disabled])')).toHaveText([
    'Entry',
    'Junior',
    'Mid',
    'Senior',
    'Staff',
    'Principal',
  ]);
  await page.keyboard.press('Tab');
  await expect(level).toBeFocused();
  await level.selectOption({ label: 'Senior' });
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Job description')).toBeFocused();
  await page.keyboard.type('LLM systems in production for merchant support.');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Team')).toBeFocused();
  await page.keyboard.type('Engineering');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Location')).toBeFocused();
  await page.keyboard.type('DIFC, Dubai');
  await page.keyboard.press('Tab');
  const owner = page.getByLabel('Hiring owner');
  await expect(owner).toBeFocused();
  await owner.selectOption({ label: 'Head of Engineering' });
  await page.keyboard.press('Tab');
  await expect(draft(page)).toBeFocused();
  // AIV-P1-165 "Save appears only when there is a draft to save": until then Draft is the one primary button.
  // Drafting is job-draft.spec.ts (AIV-P1-008) and saving job-save.spec.ts (AIV-P1-010).
  await expect(page.getByRole('button', { name: 'Save job and scoring guide' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/jobs\/new$/);
});

test('Scenario: Required fields', async ({ page }) => {
  await open(page);
  await page.getByLabel('Job type').selectOption({ label: 'AI and LLM engineering' });
  await page.getByLabel('Job description').fill('Builds LLM features.');
  await draft(page).click();
  await expect(page.getByText('Add a job title.')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/jobs\/new$/);
  // What was typed stays, and a one-line description is fine.
  await expect(page.getByLabel('Job description')).toHaveValue('Builds LLM features.');
});

test('Scenario: Discard only after editing: it asks first', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: 'Discard' })).toHaveCount(0);
  await page.getByLabel('Job title').fill('Senior AI Engineer');
  await page.getByRole('button', { name: 'Discard' }).click();
  const dialog = page.getByRole('dialog', { name: 'Discard this job?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Job title')).toHaveValue('Senior AI Engineer');

  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard job' }).click();
  await expect(page).toHaveURL(/\/app\/jobs$/);
});

test('Scenario: Only recruiters and admins can add jobs', async ({ page }) => {
  await signIn(page, { email: 'rami@example.com' });
  const response = await page.goto('/app/jobs/new');
  expect(response?.status()).toBe(403);
  await expect(page.getByText('You do not have access to add jobs.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Draft competencies' })).toHaveCount(0);
});
