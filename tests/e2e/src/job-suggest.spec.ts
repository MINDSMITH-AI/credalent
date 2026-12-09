import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-009 J1 step 4, Add a job step 2: what the description leaves out. The fake model answers from recorded fixtures
// (tests/e2e/ai-fixtures.json, the eval set's senior-ai-engineer case). The suggestions per job type are the eval set's
// (packages/ai/evals/jobs.draftCompetencies), and the duplicate filter is a unit test (modules/jobs job.test.ts).

const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';

async function draft(page: Page, description: string) {
  await signIn(page, { email: 'mira@example.com' });
  await page.goto('/app/jobs/new');
  await page.getByLabel('Job type').selectOption({ label: 'AI and LLM engineering' });
  await page.getByLabel('Job title').fill('Senior AI Engineer');
  await page.getByLabel('Job description').fill(description);
  await page.getByRole('button', { name: 'Draft competencies' }).click();
}
const suggestions = (page: Page) => page.getByRole('table', { name: 'Suggested competencies' });
const rowOf = (page: Page, name: string) => suggestions(page).getByRole('row').filter({ hasText: name });

for (const theme of themes) {
  test(`Scenario: A suggestion explains itself, starts unticked, then add and remove from the keyboard (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await draft(page, DESCRIPTION);

    await expect(page.getByRole('heading', { name: 'Missing from your description · 2 suggestions' })).toBeVisible();
    const arabic = rowOf(page, 'Arabic and bilingual NLP');
    const cells = arabic.getByRole('cell');
    await expect(cells.nth(0)).toContainText('Suggested by Credalent');
    // AIV-P1-165: the reasoning, and the line it rests on, only behind "Why suggested?", opened from the keyboard.
    const why = arabic.getByText(
      'The assistant must answer in Arabic, but the description lists no language requirement.',
    );
    await expect(why).toBeHidden();
    await expect(arabic.locator('mark')).toBeHidden();
    await arabic.getByText('Why suggested?').focus();
    await page.keyboard.press('Enter');
    await expect(why).toBeVisible();
    await expect(cells.nth(0)).toContainText(
      'Evidence expected: Work on Arabic or bilingual text: models, evals, tokenisation',
    );
    // AIV-P1-289: a suggestion starts unticked, listed in full with its source and out of the scoring guide.
    await expect(cells.nth(1)).toHaveText('');
    await expect(arabic.getByRole('button', { name: 'Add Arabic and bilingual NLP' })).toBeVisible();
    // Every AI statement cites the description: the line that implies the suggestion, in the shared highlight.
    await expect(arabic.locator('mark')).toHaveText(
      'cited from your description The assistant answers merchants in Arabic and English',
    );
    await expect(page.getByText('Weights total 100%')).toBeVisible();
    await expectAccessible(page);

    // AIV-P1-289 Scenario: Weights total 100. Ticking rebalances at once; one button toggles, so focus stays.
    const drafted = page.getByRole('table', { name: 'Drafted competencies' });
    await expect(rowOf(page, 'Product judgement').getByRole('cell').nth(1)).toHaveText('');
    await expect(drafted.getByRole('row').filter({ hasText: 'LLM systems in production' })).toContainText('35%');
    await page.getByRole('button', { name: 'Add Product judgement' }).focus();
    await page.keyboard.press('Enter');
    await expect(rowOf(page, 'Product judgement').getByRole('cell').nth(1)).toHaveText('16%');
    await expect(drafted.getByRole('row').filter({ hasText: 'LLM systems in production' })).toContainText('29%');
    await expect(page.getByText('Weights total 100%')).toBeVisible();
    await expect(page.getByText(/rebalance to 100% when you save/)).toHaveCount(0);
    const remove = page.getByRole('button', { name: 'Remove Product judgement' });
    await expect(remove).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Missing from your description · 2 suggestions' })).toBeVisible();
    await expectAccessible(page);

    await page.keyboard.press('Enter');
    // Read out by the step's polite region, which is on the page before the removal.
    await expect(page.locator('output.sr-only')).toHaveText('Product judgement removed from this scoring guide.');
    await expect(page.getByRole('button', { name: 'Add Product judgement' })).toBeFocused();
    await expect(rowOf(page, 'Product judgement').getByRole('cell').nth(1)).toHaveText('');
    await expect(page.getByText('Weights total 100%')).toBeVisible();
  });
}

// AIV-P1-289 Scenario: The left-out line is quoted, and only the description's competencies start ticked.
for (const theme of themes) {
  test(`Scenario: The left-out line is quoted (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await draft(
      page,
      'You will automate end-to-end tests for our payments app and keep the suite fast and reliable in CI. You will ' +
        'write API tests for each new service. Candidates must be under 35.',
    );
    await expect(
      page.getByText(
        'Left out: “Candidates must be under 35.” It asks for something other than a competency. Candidates are judged ' +
          'on evidence of their work.',
      ),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'From your job description · 2 competencies' })).toBeVisible();
    for (const name of ['End-to-end test automation', 'API test automation'])
      await expect(page.getByRole('button', { name: `Remove ${name}` })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Missing from your description · 2 suggestions' })).toBeVisible();
    for (const name of ['Payments domain testing', 'CI pipelines']) {
      await expect(rowOf(page, name)).toContainText('Suggested by Credalent');
      await expect(page.getByRole('button', { name: `Add ${name}` })).toBeVisible();
    }
    await expect(page.getByText('Weights total 100%')).toBeVisible();
    await page.getByRole('button', { name: 'Add CI pipelines' }).click();
    await expect(page.getByRole('button', { name: 'Remove CI pipelines' })).toBeVisible();
    await expect(page.getByText('Weights total 100%')).toBeVisible();
    await expectAccessible(page);
  });
}

test('Scenario: No suggestions', async ({ page }) => {
  await draft(page, 'You will build the eval dashboards our team reads every morning.');
  await expect(page.getByRole('heading', { name: 'Missing from your description · 0 suggestions' })).toBeVisible();
  await expect(page.getByText('Nothing obvious is missing from your description.')).toBeVisible();
  await expect(suggestions(page)).toHaveCount(0);
});
