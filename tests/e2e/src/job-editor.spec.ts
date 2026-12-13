import { expect, test, type Page } from '@playwright/test';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';

// AIV-P1-482 J1, Add a job: the scoring guide editor changes only what the recruiter changes, and fixed field errors
// clear. The fake model answers from tests/e2e/ai-fixtures.json: drafting by the description, the industry by the
// location. Copying from an earlier job after drafting is job-duplicate.spec.ts; the rules are unit tests
// (features/job-new/domain/draft.test.ts, hooks/editor.test.ts).

const AI_DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';
const PAYMENTS =
  'You will build the card acquiring platform that settles merchant payments across the Gulf. You will write ' +
  'services in TypeScript and Go, with tests. You will mentor two engineers.';

async function draft(page: Page, { type, description, location = '' }: Record<string, string>) {
  await signIn(page, { email: 'mira@example.com' });
  await page.goto('/app/jobs/new');
  // A pick before React hydrates is reset, and the title would then pick the job type.
  await hydrated(page.getByLabel('Job title'));
  await page.getByLabel('Job type').selectOption({ label: type ?? '' });
  await page.getByLabel('Job title').fill(`Editor case ${Date.now()}`);
  if (location) await page.getByLabel('Location').fill(location);
  await page.getByLabel('Job description').fill(description ?? '');
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await expect(page.getByRole('heading', { name: /^From your job description/ })).toBeVisible();
}
const drafted = (page: Page) => page.getByRole('table', { name: 'Drafted competencies' });
const weightOf = (page: Page, name: string) =>
  drafted(page).getByRole('row').filter({ hasText: name }).getByRole('cell').nth(1);

for (const theme of themes) {
  test(`Scenario: Changing a weight does not move the others, from the keyboard (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await draft(page, { type: 'AI and LLM engineering', description: AI_DESCRIPTION });
    await expect(weightOf(page, 'LLM systems in production')).toHaveText('35%');
    await expect(weightOf(page, 'Retrieval and evaluation')).toHaveText('25%');

    await page.getByRole('button', { name: 'Edit LLM systems in production' }).click();
    await page.getByLabel('Weight in percent, LLM systems in production').fill('37');
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(weightOf(page, 'LLM systems in production')).toHaveText('37%');
    await expect(weightOf(page, 'Retrieval and evaluation')).toHaveText('25%');
    await expect(page.getByText('Weights total 102% · Make it 100%')).toBeVisible();

    // Save waits for 100%.
    await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Weights must' })).toHaveText('Weights must total 100%.');
    await expect(page).toHaveURL(/\/app\/jobs\/new$/);

    // "Balance the others" previews, and nothing changes until the recruiter confirms.
    await page.getByRole('button', { name: 'Balance the others' }).focus();
    await page.keyboard.press('Enter');
    const preview = page.getByRole('dialog', { name: 'Balance the other weights?' });
    await expect(preview).toContainText('Retrieval and evaluation: 25% to');
    await expect(preview).not.toContainText('LLM systems in production');
    await expectAccessible(page);
    await preview.getByRole('button', { name: 'Keep my weights' }).click();
    await expect(page.getByText('Weights total 102% · Make it 100%')).toBeVisible();
    await page.getByRole('button', { name: 'Balance the others' }).click();
    await preview.getByRole('button', { name: 'Use these weights' }).click();
    await expect(page.getByText('Weights total 100%', { exact: true })).toBeVisible();
    await expect(weightOf(page, 'LLM systems in production')).toHaveText('37%');
  });
}

test('Scenario Outline: Done refuses a bad row', async ({ page }) => {
  await draft(page, { type: 'AI and LLM engineering', description: AI_DESCRIPTION });
  await page.getByRole('button', { name: 'Add competency' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Give this competency a name.')).toBeVisible();
  await expect(page.getByLabel('Competency name, New competency')).toBeVisible();

  await page.getByLabel('Competency name, New competency').fill('Board communication');
  await page.getByLabel('Weight in percent, Board communication').fill('150');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Use a weight from 1 to 100.')).toBeVisible();
  await expect(page.getByText('Give this competency a name.')).toHaveCount(0);
  await expect(page.getByLabel('Weight in percent, Board communication')).toBeVisible();
  await expectAccessible(page);
});

test('Scenario: Switching industry keeps what I added', async ({ page }) => {
  await draft(page, { type: 'Product management', description: PAYMENTS, location: 'DIFC, Dubai' });
  await expect(page.getByText('Credalent read this as a Payments and fintech job')).toBeVisible();
  await page.getByRole('button', { name: 'Add Authorisation and conversion rates' }).click();

  await page.getByText('Not this industry').click();
  await page.getByRole('button', { name: 'Banking and Islamic finance' }).click();
  await expect(drafted(page)).toContainText('Authorisation and conversion rates');
  await expect(page.getByRole('status').filter({ hasText: 'Kept' })).toContainText('Kept 1 competency you added.');
  await expectAccessibleInBothThemes(page);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Payments and fintech' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Kept 1 competency you added.')).toHaveCount(0);
});

test('Scenario: Errors clear once the field is fixed', async ({ page }) => {
  await signIn(page, { email: 'mira@example.com' });
  await page.goto('/app/jobs/new');
  await expect(page.getByLabel('Job type')).toHaveValue('');
  await hydrated(page.getByRole('button', { name: 'Draft competencies' }));
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await expect(page.getByText('Choose a job type.')).toBeVisible();
  await expect(page.getByText('Add a job title.')).toBeVisible();

  await page.getByLabel('Job type').selectOption({ label: 'Product management' });
  await expect(page.getByText('Choose a job type.')).toHaveCount(0);
  await page.getByLabel('Job title').fill('Head of Payments Product');
  await expect(page.getByText('Add a job title.')).toHaveCount(0);
  await expect(page.getByLabel('Job title')).not.toHaveAttribute('aria-invalid', 'true');
});
