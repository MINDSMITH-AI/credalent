import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { describeJob, expectAccessible } from './gallery.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { choose } from './choose.ts';

// AIV-P1-008 J1 step 4, Add a job step 2: Draft competencies. The model is the fake, answering from recorded fixtures
// (tests/e2e/ai-fixtures.json, the eval set's senior-ai-engineer case) by description text. Mira's "Draft Studio" and
// Karim's "Spent Budget Co" (seed.ts) are spent on by these tests only. "No candidate data reaches the prompt" and the
// citation contract's rejection of an uncited answer are unit tests (modules/jobs draft-competencies.test.ts).

const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';
const FAILING = 'You will keep our flaky assistants running.';

async function fill(page: Page, title: string, description: string, email = 'mira@example.com') {
  await signIn(page, { email });
  await page.goto('/app/jobs/new');
  await describeJob(page);
  await choose(page.getByLabel('Job type'), { label: 'AI and LLM engineering' });
  await page.getByLabel('Job title').fill(title);
  await page.getByLabel('Job description').fill(description);
}
const draftButton = (page: Page) => page.getByRole('button', { name: 'Draft competencies' });
const table = (page: Page) => page.getByRole('table', { name: 'Drafted competencies' });
const rowOf = (page: Page, name: string) => table(page).getByRole('row').filter({ hasText: name });

test('Scenario: Drafting the Senior AI Engineer description, cited, from the keyboard', async ({ page }) => {
  await fill(page, 'Senior AI Engineer', DESCRIPTION);
  // AIV-P1-165 "Save appears only when there is a draft to save".
  const saveButton = page.getByRole('button', { name: 'Save job and scoring guide' });
  await expect(saveButton).toHaveCount(0);
  await draftButton(page).focus();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('heading', { name: 'From your job description · 4 competencies' })).toBeVisible();
  await expect(saveButton).toBeVisible();
  const rows = [
    [
      'LLM systems in production',
      '35%',
      'ship and run LLM assistants and retrieval systems that real merchants use every day',
    ],
    ['Retrieval and evaluation', '25%', 'build the eval sets and retrieval metrics that decide what we ship'],
    ['Python service engineering', '20%', 'write production Python services, with tests, and deploy them yourself'],
    ['Cost and reliability', '20%', 'You keep latency, cost per request and incidents in check'],
  ] as const;
  // AIV-P1-697: "Your description" sits beside the competencies, each line that became one highlighted with its number.
  const map = page.getByRole('region', { name: 'Your description' });
  for (const [i, [name, weight, quote]] of rows.entries()) {
    const row = rowOf(page, name);
    await expect(row.getByRole('cell').nth(1)).toHaveText(weight);
    // Scenario: Every drafted competency cites the description: its sentence, the quote in the shared highlight.
    await expect(map.getByRole('link', { name: `Go to competency ${i + 1}, ${name}` })).toBeVisible();
    await expect(map.locator('mark').filter({ hasText: quote })).toHaveText(`cited from your description ${quote}`);
  }
  // A number takes the recruiter to its competency, from the keyboard.
  await map.getByRole('link', { name: `Go to competency 2, ${rows[1][0]}` }).focus();
  await page.keyboard.press('Enter');
  await expect(rowOf(page, rows[1][0]).locator('[id^="competency-"]')).toBeFocused();
  await expectAccessible(page);

  // Keep, edit and remove, by keyboard. Nothing is applied beyond this page.
  await rowOf(page, 'Cost and reliability').getByRole('button', { name: 'Edit Cost and reliability' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Competency name, Cost and reliability')).toBeFocused();
  await choose(page.getByLabel('Level the job needs, Cost and reliability'), { label: 'Proficient (3 of 5)' });
  await choose(page.getByLabel('Type, Cost and reliability'), { label: 'Mandatory' });
  await table(page).getByRole('button', { name: 'Done' }).click();
  await expect(rowOf(page, 'Cost and reliability').getByRole('cell').nth(2)).toHaveText('Proficient (3 of 5)');
  await expect(rowOf(page, 'Cost and reliability').getByRole('cell').nth(3)).toHaveText('Mandatory');

  await rowOf(page, 'Python service engineering')
    .getByRole('button', { name: 'Remove Python service engineering' })
    .focus();
  await page.keyboard.press('Enter');
  // Removed from the scoring guide, kept on the page to restore (AIV-P1-009); the heading counts the three kept.
  await expect(rowOf(page, 'Python service engineering')).toContainText(
    'Python service engineering removed from this scoring guide.',
  );
  await expect(page.getByRole('button', { name: 'Restore Python service engineering' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'From your job description · 3 competencies' })).toBeVisible();
});

// AIV-P1-145: the cap is 12. The eval set's qa-automation-long case states ten needs; at a cap of 8 the last were lost.
const LONG = [
  'You will own test automation for the checkout and payments web app used by merchants every day.',
  'What you will do:',
  '- Design and maintain end-to-end tests in Playwright for the checkout flows.',
  '- Write API tests for the payments and refunds services.',
  '- Run the tests in our CI pipeline and keep them fast and stable.',
  '- Find and fix flaky tests, and report what caused them.',
  '- Plan test coverage with product managers and engineers before work starts.',
  '- Test accessibility with screen readers and automated checks.',
  '- Run load tests before every sales event and report the results.',
  '- Review pull requests for testability.',
  '- Write clear bug reports that engineers can reproduce.',
  '- Mentor two junior testers.',
].join('\n');
async function draftLong(page: Page, title: string) {
  await fill(page, title, LONG);
  await choose(page.getByLabel('Job type'), { label: 'QA and test automation' });
  await draftButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'From your job description · 10 competencies' })).toBeVisible();
}

test("Scenario: A long description's stated needs all appear in Add a job, from the keyboard", async ({ page }) => {
  await draftLong(page, 'Senior QA Automation Engineer, Checkout');
  // Ten competencies, each marking one line of the description in "Your description" (AIV-P1-697).
  const map = page.getByRole('region', { name: 'Your description' });
  const marks = map.locator('mark');
  await expect(marks).toHaveCount(10);
  for (const mark of await marks.all()) {
    const quote = (await mark.innerText()).replace('cited from your description', '').trim();
    expect(LONG.split('\n').some((line) => line.includes(quote))).toBe(true);
  }
  // The last stated need, which a cap of 8 dropped.
  await expect(map.getByRole('link', { name: 'Go to competency 10, Mentoring Junior Testers' })).toBeVisible();
  await expect(marks.filter({ hasText: 'Mentor two junior testers.' })).toHaveCount(1);
  await expect(page.getByText('Weights total 100%')).toBeVisible();

  await rowOf(page, 'Mentoring Junior Testers').getByRole('button', { name: 'Edit Mentoring Junior Testers' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Competency name, Mentoring Junior Testers')).toBeFocused();
  await table(page).getByRole('button', { name: 'Done' }).click();
  await rowOf(page, 'Mentoring Junior Testers')
    .getByRole('button', { name: 'Remove Mentoring Junior Testers' })
    .focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'From your job description · 9 competencies' })).toBeVisible();
});

test('Scenario: The longer draft stays a draft the recruiter decides on', async ({ page, context }) => {
  const title = `Long QA Engineer ${Date.now()}`;
  await draftLong(page, title);
  await expect(page.getByText('Nothing is saved until you choose Save job and scoring guide.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove Bug Reporting' }).click();
  // Nothing was saved by drafting or removing: another tab's Jobs list has no such job.
  const jobs = await context.newPage();
  for (const tab of ['drafts', 'active']) {
    await jobs.goto(`/app/jobs?filter=${tab}`);
    await expect(jobs.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
    await expect(jobs.getByText(title)).toHaveCount(0);
  }

  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByText(/Job saved\. These competencies are now version 1/)).toBeVisible();

  // Version 1, a draft, with exactly the rows she kept (the drafted ones; the two suggestions were left unticked,
  // AIV-P1-289) and weights totalling 100.
  await jobs.goto('/app/jobs?filter=drafts');
  await expect(jobs.getByRole('article').filter({ has: jobs.getByRole('link', { name: title }) })).toContainText(
    'Draft',
  );
  await jobs.getByRole('link', { name: title }).click();
  await expect(jobs.getByRole('heading', { name: 'Version 1 is ready for you to approve' })).toBeVisible();
  const rows = jobs.getByRole('list', { name: 'What the job needs' }).getByRole('listitem').filter({ hasText: /\d+%/ });
  await expect(rows).toHaveCount(9);
  const weights = (await rows.allInnerTexts()).map((text) => Number(/(\d+)%/.exec(text)?.[1]));
  expect(weights.reduce((sum, weight) => sum + weight, 0)).toBe(100);
  await expect(rows.filter({ hasText: 'Mentoring Junior Testers' })).toHaveCount(1);
  await expect(jobs.getByText('Bug Reporting')).toHaveCount(0);
});

// AIV-P1-485: a redraft says what changed (the fake answers "eval dashboards" with one competency, ai-fixtures.json).
test('Scenario: A redraft says what changed', async ({ page }) => {
  await fill(page, 'Senior AI Engineer', DESCRIPTION);
  await draftButton(page).click();
  await expect(page.getByRole('heading', { name: 'From your job description · 4 competencies' })).toBeVisible();

  await page.getByRole('button', { name: 'Edit job details' }).click();
  await page.getByLabel('Job description').fill('You will build the eval dashboards our team reads every morning.');
  await draftButton(page).click();
  await page.getByRole('button', { name: 'Replace and draft' }).click();

  await expect(page.getByText('This draft has 1 competency (was 4).')).toBeVisible();
  await expect(page.getByText('Added: Eval dashboards.')).toBeVisible();
  await expect(page.getByText(/^Removed: LLM systems in production/)).toBeVisible();
  await expectAccessibleInBothThemes(page);
});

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
  await expect(page.getByLabel('Competency name, New competency')).toBeFocused();
  await page.keyboard.type('Assistant operations');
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
    await expect(rowOf(page, name).getByRole('cell').nth(1)).toHaveText(weight);

  // Taking the defaults approves nothing: the saved scoring guide waits for its approval.
  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByText(/Job saved\. These competencies are now version 1/)).toBeVisible();
  await page.goto('/app/jobs?filter=drafts');
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { name: 'Version 1 is ready for you to approve' })).toBeVisible();
});

test('The daily AI budget is used: a clear state, and competencies by hand', async ({ page }) => {
  await fill(page, 'Senior AI Engineer', DESCRIPTION, 'karim@example.com');
  await draftButton(page).click();
  await expect(page.getByRole('alert').filter({ hasText: 'AI allowance' })).toHaveText(
    'This workspace has used today’s AI allowance. You can add competencies yourself, or draft them tomorrow.',
  );
  await expect(page.getByRole('button', { name: 'Add competency' })).toBeVisible();
});
