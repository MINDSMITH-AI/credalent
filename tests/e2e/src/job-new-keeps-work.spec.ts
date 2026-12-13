import { expect, test, type Page } from '@playwright/test';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';

// AIV-P1-481 J1, Add a job: a half-made job survives a refresh or a click away, a save moves to the saved job, and a
// double click saves one job. The fake model drafts from tests/e2e/ai-fixtures.json (the job-save.spec.ts description:
// 4 drafted competencies and 2 suggestions). The request id's idempotency on PostgreSQL is tests/integration jobs.test.ts.

const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';
const RESTORED = 'We restored what you typed.';

async function draft(page: Page, title: string) {
  await page.goto('/app/jobs/new');
  // A pick before React hydrates is reset, and the title would then pick the job type.
  await hydrated(page.getByLabel('Job title'));
  await page.getByLabel('Job type').selectOption({ label: 'AI and LLM engineering' });
  await page.getByLabel('Job title').fill(title);
  await page.getByLabel('Job description').fill(DESCRIPTION);
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await expect(page.getByRole('heading', { name: 'From your job description · 4 competencies' })).toBeVisible();
}
const save = (page: Page) => page.getByRole('button', { name: 'Save job and scoring guide' });
const jobsRows = (page: Page, title: string) =>
  page.getByRole('article').filter({ has: page.getByRole('link', { name: title, exact: true }) });

for (const theme of themes) {
  test(`Scenario: Leaving with unsaved work asks first, from the keyboard (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: 'mira@example.com' });
    await draft(page, `Leave test ${theme} ${Date.now()}`);

    // The sidebar's Jobs link, from the keyboard.
    await page.getByRole('navigation').getByRole('link', { name: 'Jobs', exact: true }).first().focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Leave without saving?' });
    await expect(dialog).toContainText('What you typed is not saved.');
    await expect(dialog.getByRole('button', { name: 'Stay' })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/app\/jobs\/new$/);
    await expect(page.getByRole('heading', { name: 'From your job description · 4 competencies' })).toBeVisible();

    // Leave goes, and the kept draft goes with it.
    await page.getByRole('navigation').getByRole('link', { name: 'Jobs', exact: true }).first().click();
    await dialog.getByRole('button', { name: 'Leave' }).click();
    await page.waitForURL(/\/app\/jobs$/);
    await page.goto('/app/jobs/new');
    await expect(page.getByLabel('Job title')).toHaveValue('');
    await expect(page.getByText(RESTORED)).toHaveCount(0);
  });
}

test('Scenario: A refresh restores the draft, and Start again empties it', async ({ page }) => {
  await signIn(page, { email: 'mira@example.com' });
  await draft(page, 'Refresh test');
  // Reload asks the browser's own question first; accept it.
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: RESTORED })).toBeVisible();
  await hydrated(page.getByRole('button', { name: 'Start again' }));
  await page.getByRole('button', { name: 'Edit job details' }).click();
  await expect(page.getByLabel('Job title')).toHaveValue('Refresh test');
  await expect(page.getByLabel('Job type')).toHaveValue('ai_llm_engineering');
  await expect(page.getByLabel('Job description')).toHaveValue(DESCRIPTION);
  await expect(page.getByRole('heading', { name: 'From your job description · 4 competencies' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Drafted competencies' }).getByRole('row')).toHaveCount(5);
  await expectAccessibleInBothThemes(page);

  await page.getByRole('button', { name: 'Start again' }).click();
  await expect(page.getByLabel('Job title')).toHaveValue('');
  await expect(page.getByText(RESTORED)).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Job title')).toHaveValue('');
  await expect(page.getByText(RESTORED)).toHaveCount(0);
});

test('Scenario: Saving moves to the saved job, once; a double click saves one job', async ({ page }) => {
  await signIn(page, { email: 'mira@example.com' });
  // Add a job is opened from Jobs, so Back has somewhere to go.
  await page.goto('/app/jobs');
  const title = `Double click test ${Date.now()}`;
  await draft(page, title);
  await save(page).dblclick();
  await page.waitForURL(/\/app\/jobs\/[0-9a-f-]{36}\/rubric$/);
  await expect(page).toHaveTitle(`Scoring guide · ${title} · Credalent`);
  await expect(page.getByText(/^Job saved\./)).toBeFocused();
  await expect(page.getByText(/^Job saved\./)).toHaveCount(1);
  await expectAccessible(page);

  // Back never returns to an emptied Add a job; a reload does not say "Job saved" again.
  await page.goBack();
  await expect(page).not.toHaveURL(/\/app\/jobs\/new$/);
  await page.goForward();
  await page.waitForURL(/\/rubric$/);
  await expect(page).toHaveTitle(`Scoring guide · ${title} · Credalent`);
  await page.reload();
  await expect(page).toHaveTitle(`Scoring guide · ${title} · Credalent`);
  await expect(page.getByText(/^Job saved\./)).toHaveCount(0);

  // Exactly one job was created.
  await page.goto('/app/jobs?filter=drafts');
  await expect(jobsRows(page, title)).toHaveCount(1);
});

test('Scenario: Discard clears the kept draft', async ({ page }) => {
  await signIn(page, { email: 'mira@example.com' });
  await draft(page, 'Discard test');
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('dialog', { name: 'Discard this job?' }).getByRole('button', { name: 'Discard job' }).click();
  await page.waitForURL(/\/app\/jobs$/);
  await page.goto('/app/jobs/new');
  await expect(page.getByLabel('Job title')).toHaveValue('');
  await expect(page.getByText(RESTORED)).toHaveCount(0);
});
