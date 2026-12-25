import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { describeJob, expectAccessible, hydrated } from './gallery.ts';
import { choose } from './choose.ts';

// AIV-P1-010 J1 step 5, Add a job step 3: save the job with rubric version 1 as a draft. The fake model answers from
// tests/e2e/ai-fixtures.json (the eval set's senior-ai-engineer case: 4 drafted competencies totalling 100%, and 2
// suggestions that start unticked, AIV-P1-289). What is stored (weights rebalanced to exactly 100, level and type,
// origin, one transaction) is tests/integration jobs.test.ts.

const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English. ' +
  // AIV-P1-696: only this journey's description gets a skills answer (ai-fixtures.json), so other drafts stay skill-free.
  'You will share the on-call rota with the platform team.';

async function draft(page: Page, title: string) {
  await signIn(page, { email: 'mira@example.com' });
  await page.goto('/app/jobs/new');
  await hydrated(page.getByLabel('Job type'));
  await describeJob(page);
  await choose(page.getByLabel('Job type'), { label: 'AI and LLM engineering' });
  // AIV-P1-556: the draft proposes each level for this seniority; nothing is saved until the recruiter saves.
  await choose(page.getByLabel('Seniority track'), { label: 'Individual contributor' });
  await choose(page.getByLabel('Seniority', { exact: true }), { label: 'Senior' });
  await page.getByLabel('Job title').fill(title);
  await page.getByLabel('Job description').fill(DESCRIPTION);
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await expect(page.getByRole('button', { name: /^Credalent suggests 2 competencies/ })).toBeVisible();
}
const save = (page: Page) => page.getByRole('button', { name: 'Save job and scoring guide' });
const SAVED =
  'Job saved. These competencies are now version 1 of this job’s own scoring guide, marked as a draft. Other jobs keep ' +
  'their own scoring guides.';
const jobsRow = (page: Page, title: string) =>
  page.getByRole('article').filter({ has: page.getByRole('link', { name: title }) });

test('Scenario: Save with weights totalling 100, after editing a level and type', async ({ page }) => {
  const title = `Saved AI Engineer ${Date.now()}`;
  await draft(page, title);
  await expect(page.getByText('Weights total 100%')).toBeVisible();

  // Scenario: Edit a level and type.
  // Scenario: The draft uses role and seniority: each drafted competency has a proposed level in the preview.
  await page.getByRole('button', { name: 'Show details of Cost and reliability' }).click();
  await expect(page.getByRole('group', { name: 'Level the job needs, Cost and reliability' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit Cost and reliability' }).click();
  await choose(page.getByLabel('Level the job needs, Cost and reliability'), { label: 'Proficient (3 of 5)' });
  await choose(page.getByLabel('Type, Cost and reliability'), { label: 'Mandatory' });
  await page.getByRole('button', { name: 'Done' }).click();
  // AIV-P1-696 Scenario: each competency has its group of skills; a suggested one is offered and saved only once picked.
  await expect(page.getByRole('list', { name: 'Skills for LLM systems in production' })).toContainText(
    'Retrieval-augmented generation',
  );
  await page
    .getByRole('button', { name: 'Add Tracing and observability for AI services to Python service engineering' })
    .click();
  await expect(page.getByRole('list', { name: 'Skills for Python service engineering' })).toContainText(
    'Tracing and observability for AI services',
  );
  await save(page).click();
  // AIV-P1-481: the save moves to the saved job's scoring guide, which says "Job saved" once.
  await page.waitForURL(/\/app\/jobs\/[0-9a-f-]+\/rubric(\?saved=1)?$/);
  await expect(page.getByRole('status').filter({ hasText: SAVED })).toBeVisible();
  await expect(page).toHaveTitle(`Scoring guide · ${title} · Credalent`);
  // Scenario: A role belongs to a family: the job shows "Family · Role" and its seniority.
  await expect(page.getByText('AI and LLM engineering · Seniority: Senior (Individual contributor)')).toBeVisible();
  // AIV-P1-696: the picked skill was saved under its competency.
  await page.getByRole('button', { name: 'Show details for Python service engineering' }).click();
  await expect(page.getByText('Tracing and observability for AI services')).toBeVisible();
  await expectAccessible(page);

  // Scenario: Nothing is assessed from a draft.
  await page.goto('/app/jobs?filter=drafts');
  await expect(jobsRow(page, title)).toContainText('Draft');
});
