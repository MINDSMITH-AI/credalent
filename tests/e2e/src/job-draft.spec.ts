import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { describeJob, expectAccessible } from './gallery.ts';
import { choose } from './choose.ts';

// AIV-P1-008 J1 step 4, Add a job step 2: the model is the fake, so this job's description makes it fail. Mira's "Draft
// Studio" (seed.ts). Drafting itself is the journeys' walk; its states, citations and editor are job-new unit tests.

const FAILING = 'You will keep our flaky assistants running.';

async function fill(page: Page, title: string, description: string) {
  await signIn(page, { email: 'mira@example.com' });
  await page.goto('/app/jobs/new');
  await describeJob(page);
  await choose(page.getByLabel('Job type'), { label: 'AI and LLM engineering' });
  await page.getByLabel('Job title').fill(title);
  await page.getByLabel('Job description').fill(description);
}
const draftButton = (page: Page) => page.getByRole('button', { name: 'Draft competencies' });
const rowOf = (page: Page, name: string) =>
  page.getByRole('list', { name: 'Competencies', exact: true }).locator(':scope > li').filter({ hasText: name });

// Each run is three failed attempts, and five in a row open the client's circuit breaker for every other test on this server.
test('Scenario: Drafting in progress, then the AI service fails', async ({ page }) => {
  // A title of its own per attempt: the job is saved at the end and found by it.
  const title = `Flaky AI Engineer ${Date.now()}`;
  await fill(page, title, FAILING);
  await draftButton(page).click();
  // The fake fails every attempt, and the client retries with back-off: well over a second.
  const busy = page.getByRole('button', { name: 'Drafting competencies…' });
  await expect(busy).toBeDisabled();
  await expect(page.getByRole('alert').filter({ hasText: 'Credalent could not draft' })).toHaveText(
    'Credalent could not draft competencies. You can try again or add them yourself.',
    { timeout: 20_000 },
  );
  await expect(draftButton(page)).toBeEnabled();

  // The recruiter writes competencies by hand, or starts from the job type's starters.
  await page.getByRole('button', { name: 'Add competency' }).click();
  await page.getByLabel('Competency name, New competency').fill('Assistant operations');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(rowOf(page, 'Assistant operations')).toBeVisible();
  await page.getByRole('button', { name: 'Remove Assistant operations' }).click();
  // A job is saved with its scoring guide: saving with no competency kept asks for one and stores nothing.
  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Keep at least' })).toHaveText(
    'Keep at least one competency to save the job and scoring guide.',
  );
  await expect(page).toHaveURL(/\/app\/jobs\/new$/);
  await page.getByRole('button', { name: 'Use the starter competencies' }).click();
  // AIV-P1-683: the job type's default competencies arrive with their master data weights (migration 0047).
  for (const [name, weight] of [
    ['LLM systems in production', '30%'],
    ['Retrieval and evaluation', '25%'],
    ['Python service engineering', '25%'],
    ['Cost and reliability', '20%'],
  ] as const)
    await expect(rowOf(page, name).getByRole('group', { name: `Weight of ${name}` })).toContainText(weight);

  // AIV-P1-698: a block of the summary's weight bar opens its competency; then the save.
  await page.getByRole('button', { name: '2. Retrieval and evaluation, 25%, Mandatory' }).click();
  await expect(page.getByRole('button', { name: 'Show details of Retrieval and evaluation' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expectAccessible(page);

  // Taking the defaults approves nothing: the saved scoring guide waits for its approval.
  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByText(/Job saved\. These competencies are now version 1/)).toBeVisible();
  await page.goto('/app/jobs?filter=drafts');
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { name: 'Version 1 is ready for you to approve' })).toBeVisible();
});
