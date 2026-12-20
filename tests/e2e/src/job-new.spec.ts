import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { describeJob, expectAccessible } from './gallery.ts';
import { choose, nativeOf } from './choose.ts';

// AIV-P1-007 J1 step 3, Add a job step 1 (seed.ts: Alex at Demo Hiring Co with hiring owner "Head of Engineering" and
// interviewer Rami; Nadia Freelance has no hiring owner).

const open = async (page: Page, email = 'alex@example.com') => {
  await signIn(page, { email });
  await page.goto('/app/jobs/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Add a job' })).toBeVisible();
};
// The Senior AI Engineer description the fake model drafts from (ai-fixtures.json, job-draft.spec.ts).
const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';
const draft = (page: Page) => page.getByRole('button', { name: 'Draft competencies' });

test('J1: paste the description and add notes from the keyboard, then fill the job card it opens', async ({ page }) => {
  await open(page);
  await expectAccessible(page);

  // Pilot-JobNew: the description comes first, then the file chooser, then the notes, then Draft competencies.
  const box = page.getByLabel('Job description');
  await box.focus();
  await page.keyboard.type('LLM systems in production for merchant support.');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Choose a PDF or Word file' })).toBeFocused();
  await page.keyboard.press('Tab');
  const addNotes = page.getByRole('button', { name: 'Add your notes' });
  await expect(addNotes).toBeFocused();
  await page.keyboard.press('Enter');
  const notes = page.getByLabel('Your notes');
  await expect(notes).toBeFocused();
  await page.keyboard.type('Call with the Head of Product: first product is an Arabic and English assistant.');
  await page.keyboard.press('Tab');
  await expect(draft(page)).toBeFocused();
  // The job's own fields wait for the next step: the first one shows only the description, notes and the one primary.
  await expect(page.getByLabel('Job title')).toBeHidden();

  // With no job type to draft for (the fake model reads nothing here), Draft opens the job card instead of drafting.
  await page.keyboard.press('Enter');
  const jobType = page.getByLabel('Job type');
  await expect(jobType).toBeVisible();
  await expect(page.getByText('Choose a job type.')).toBeVisible();
  await expect(page.getByText('We could not read the details. Fill them in on the next screen.')).toBeVisible();
  // AIV-P1-154: counted from the list, because the operator specs publish catalogue versions with more job types.
  const offered = await nativeOf(jobType).locator('option:not([disabled])').count();
  await expect(jobType).toHaveAccessibleDescription(
    new RegExp(`During the pilot, Credalent covers these ${offered} job types\\.`),
  );
  await choose(jobType, { label: 'AI and LLM engineering' });
  // AIV-P1-556: the seniority, a track then one of its levels (the option lists are NewJobForm.test.tsx's).
  const track = page.getByLabel('Seniority track');
  await choose(track, { label: 'Individual contributor' });
  await choose(page.getByLabel('Seniority', { exact: true }), { label: 'Senior' });
  await page.getByLabel('Team').fill('Engineering');
  await page.getByLabel('Location').fill('DIFC, Dubai');
  await choose(page.getByLabel('Work mode'), { label: 'Hybrid' });
  await choose(page.getByLabel('Hiring owner'), { label: 'Head of Engineering' });
  // AIV-P1-165 "Save appears only when there is a draft to save": until then Draft is the one primary button.
  // Drafting is job-draft.spec.ts (AIV-P1-008) and saving job-save.spec.ts (AIV-P1-010).
  await expect(page.getByRole('button', { name: 'Save job and scoring guide' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/jobs\/new$/);
  // The notes are kept in the page's draft with the description: a refresh restores both.
  await page.reload();
  await expect(page.getByText('We restored what you typed.')).toBeVisible();
  await expect(page.getByLabel('Job description')).toHaveValue('LLM systems in production for merchant support.');
  await expect(page.getByLabel('Your notes')).toHaveValue(/first product is an Arabic and English assistant/);
});

test('Scenario: Required fields: a drafted job still needs its title to be saved', async ({ page }) => {
  await open(page);
  await describeJob(page);
  await choose(page.getByLabel('Job type'), { label: 'AI and LLM engineering' });
  await page.getByLabel('Job description').fill(DESCRIPTION);
  await draft(page).click();
  await expect(page.getByRole('heading', { name: 'From your job description · 4 competencies' })).toBeVisible();
  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByText('Add a job title.')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/jobs\/new$/);
  // What was typed stays, and the fields to fix open again.
  await expect(page.getByLabel('Job description')).toHaveValue(DESCRIPTION);
});

test('Scenario: Discard only after editing: it asks first', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: 'Discard' })).toHaveCount(0);
  await page.getByLabel('Job description').fill('Senior AI Engineer');
  await page.getByRole('button', { name: 'Discard' }).click();
  const dialog = page.getByRole('dialog', { name: 'Discard this job?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Job description')).toHaveValue('Senior AI Engineer');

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
