import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { describeJob, expectAccessible } from './gallery.ts';
import { choose } from './choose.ts';

// AIV-P1-064 J1, Add a job step 2: the detected industry's pack suggestions, kept or left by the recruiter.
// The fake model answers from tests/e2e/ai-fixtures.json: detection by the job's location, drafting by its description.
// What is stored (origin domain_pack, pack key and version) is tests/integration jobs.test.ts; the other industry choices
// are unit tests (features/job-new: domain/draft.test.ts, components/CompetencyDraft.test.tsx).

const SENTENCE = 'You will build the card acquiring platform that settles merchant payments across the Gulf.';
const PAYMENTS = `${SENTENCE} You will write services in TypeScript and Go, with tests. You will mentor two engineers.`;
const CORE = [
  'Idempotent payment APIs and retries',
  'Ledger and double-entry accounting',
  'Reconciliation and settlement',
  'PCI DSS scope reduction and tokenisation',
];

async function draft(page: Page, title: string, description: string, location: string) {
  await signIn(page, { email: 'mira@example.com' });
  await page.goto('/app/jobs/new');
  await describeJob(page);
  await choose(page.getByLabel('Job type'), { label: 'Software engineering' });
  await page.getByLabel('Job title').fill(title);
  await page.getByLabel('Location').fill(location);
  await page.getByLabel('Job description').fill(description);
  await page.getByRole('button', { name: 'Draft competencies' }).click();
}
const packList = (page: Page, industry: string) =>
  page.getByRole('list', { name: `Suggestions from the ${industry} kit` });
const SAVED =
  'Job saved. These competencies are now version 1 of this job’s own scoring guide, marked as a draft. Other jobs keep ' +
  'their own scoring guides.';

test("Scenario: The pack's core competencies are suggested, and I decide what stays", async ({ page }) => {
  await draft(page, `Senior Backend Engineer, Payments ${Date.now()}`, PAYMENTS, 'DIFC, Dubai');

  await expect(page.getByText('Credalent read this as a Payments and fintech job')).toBeVisible();
  // AIV-P1-698: the suggestions are folded to one line.
  await page.getByRole('button', { name: /^Credalent suggests/ }).click();
  await expect(page.getByRole('heading', { name: 'For a Payments and fintech job · 4 suggestions' })).toBeVisible();
  for (const name of CORE) await expect(packList(page, 'Payments and fintech')).toContainText(name);
  await expectAccessible(page);

  // Scenario: I decide what stays. Added, it gets its share at once and the weights still total 100.
  await page.getByRole('button', { name: 'Add Reconciliation and settlement' }).click();
  await expect(page.getByRole('button', { name: 'Remove Reconciliation and settlement' })).toBeVisible();
  await expect(page.getByText('Weights total 100%')).toBeVisible();

  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByRole('status').filter({ hasText: SAVED })).toBeVisible();
});
